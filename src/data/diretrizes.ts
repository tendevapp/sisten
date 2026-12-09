/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Conteúdo da página "Diretrizes" (AdminPanel) — manual técnico interno do SISTEN.
 *
 * Isto é DADO, não UI: quem for atualizar uma regra de negócio documentada aqui deve
 * editar este arquivo (e adicionar uma entrada em CHANGELOG) junto com a mudança de
 * código correspondente. O componente que renderiza isso é `src/components/admin/Diretrizes.tsx`.
 */

export interface DiretrizesSecao {
  titulo: string;
  itens: string[];
}

export interface DiretrizesPagina {
  id: string;
  nome: string;
  arquivo?: string;
  secoes: DiretrizesSecao[];
}

export interface DiretrizesDominio {
  id: string;
  nome: string;
  icone: string;
  resumo: string;
  paginas: DiretrizesPagina[];
}

export interface ChangelogEntry {
  data: string;
  resumo: string;
}

export const CHANGELOG: ChangelogEntry[] = [
  { data: '2026-12-09', resumo: 'Almoxarifado > Inventário Cíclico — Exportação de Planilha INVENTÁRIO TEN e Fichas de Contagem Cegas por Duplas (`InventarioCiclico.tsx`, `ExportarFichasDuplasModal.tsx`, `inventarioFichasDuplas.ts`, `exportInventarioFichasExcel.ts`, `exportInventarioFichasPdf.ts`): 1. Adicionada configuração pré-exportação (na visão geral e dentro de qualquer inventário aberto) definindo quantidade e integrantes opcionais das duplas e modo de equalização (esforço operacional vs. nº de itens); 2. Motor espacial agrupa itens da ZL0024 por bloco/prateleira física indivisível (evitando duas duplas na mesma prateleira), fatia zonas contíguas por programação dinâmica min-max e equilibra sobras com itens sem posição agrupados por família, designando automaticamente `Dupla 2` para recontagem cruzada; 3. Exportação de Fichas Cegas em PDF A4 paisagem (sem saldo e sem valor, com quebra de página por dupla); 4. Exportação de planilha `.xlsx` fiel ao modelo `INVENTÁRIO TEN`, com abas individuais `Ficha Dupla A..N` (na mesma ordem do PDF para digitação rápida, com saldo ZL0024 e indicação automática de resultado/ação), fórmulas vinculando as fichas à aba consolidada, `Resumo Duplas` e base `ZL0024`.' },
  { data: '2026-12-08', resumo: 'Suprimentos > Avaliação de Fornecedores — Separação Serviços/Contratos (FRM.SUP-0003) × Materiais (FRM.SUP-0005), Relatório das Respostas e Modelo FRM.SUP-0013 (`AvaliacaoFornecedores.tsx`, `TabFrm.tsx`, `FrmFormModal.tsx`, `TabRelatorios.tsx`, `TabPainel.tsx`, `FornecedorHistoricoModal.tsx`, `avaliacaoFornecedores.ts`, `avaliacaoFornecedoresRelatorio.ts`, `exportAvaliacaoFornecedoresExcel.ts`, `exportAvaliacaoFornecedorPdf.ts`, migration `20261208120000_sup_avaliacao_servicos_e_plano.sql`): 1. Fornecedores separados automaticamente entre Materiais (POs regulares → FRM.SUP-0005) e Serviços/Contratos (POs `ZP06`, POs com contrato e contratos vigentes da `sap_me3n_contrato` → FRM.SUP-0003); 2. Implementado questionário oficial FRM.SUP-0003 (13 questões, pesos oficiais e tabela de Plano de Desenvolvimento com Desvio, Ação Corretiva, Responsável e Prazo); 3. Nova aba "Relatórios & FRM.SUP-0013" trazendo o Relatório das Respostas (consolidado por questão + detalhamento) e o modelo oficial FRM.SUP-0013 (Rev. 06) com quadro resumo Positivo/Regular/Negativo/Total e exportação em Excel (`.xlsx`) e PDF.' },
  { data: '2026-12-02', resumo: 'Portaria > Registro de Chegada de Transportes (`PortariaTransportes.tsx`, `RelatorioChegadasTransporte.tsx`, `portariaTransportesExcel.ts`, `relatorioChegadasTransporte.ts`, `portariaApi.ts`, migration `20261202090000_port_transportes_padronizar_guimaraes.sql`): 1. Adicionada exportação para Excel (`.xlsx`) tanto nos Lançamentos do dia quanto no Relatório de chegadas (com abas Resumo, Por Leva, Chegadas, Atrasos, Recorrências, Faltas de Rotas e Dia da Semana); 2. Padronizadas todas as variações da empresa "Guimarães" / "Guimaraes" para `GUIMARAES` nos registros existentes do banco (`supabase-sisten`), em novas gravações (trigger + normalização da API) e nos filtros/relatórios.' },
  { data: '2026-12-01', resumo: 'SSMA > Módulos de Acesso e Ficha de EPI (`pages.ts`, `PageAccessModal.tsx`, `SsmaHub.tsx`, `ssmaFichaEpiApi.ts`, `FichaEpiDocumento.tsx`, `FichaEpiDetalheModal.tsx`, `FichasEpiLista.tsx`, `NovaFichaEpi.tsx`, migrations `20261201153000` e `20261201160000`): 1. Módulo SSMA estratificado em Módulos de Acesso exibindo Cadastros (`ssma_book_epis`, `ssma_epi_por_funcao`), Formulários, Ações Especiais (`ssma_ficha_epi_cancelar`, `ssma_rid_editar_todas`, `ssma_rid_relatorio`) e Biometria (`ssma_biometria`, `bio_assinar`, `bio_cadastrar`); 2. Botões de cancelar ficha e retirar item avulso na Ficha de EPI passam a exigir `admin` ou a permissão `ssma_ficha_epi_cancelar` (nasce desmarcada); 3. Retirada de item único em fichas ativas (assinadas ou pendentes) remove o item também da RQB/RSS ainda não exportada (e cancela a ficha se for o último item) e **bloqueia com aviso** caso a RQB vinculada já tenha sido exportada ao SAP, exigindo regularizar/reabrir a baixa no Almoxarifado antes; 4. Log imutável (`ssma_fichas_epi_log`) salvo a cada cancelamento ou retirada de item, consultável no detalhe da ficha e na aba "Fichas emitidas"; 5. Alerta de possível erro de lançamento com confirmação obrigatória e destaque visual ao incluir material do catálogo SAP fora do Book de EPIs.' },
  { data: '2026-11-30', resumo: 'Suprimentos > Contratos — Nova aba Conversor PDF (`TabConversorPdf.tsx`, `pdfConversorGratuito.ts`, `Contratos.tsx`, `pages.ts`): adicionada aba para converter um ou vários PDFs em Markdown (GFM) usando apenas ferramentas gratuitas e 100% locais no navegador (`pdfjs-dist` para texto digital preservando títulos, listas e tabelas + fallback automático por página para OCR local em português via `tesseract.js` em páginas escaneadas), com fila em lote, cópia em 1 clique (individual ou consolidada), visualização formatada, conferência lado a lado com o PDF original e download `.md`. Nasce restrita a `admin` sob a permissão `sup_contratos_conversor_pdf`.' },
  { data: '2026-11-27', resumo: 'Cadastro de Itens offline — Material Já Cadastrado Noutro Aparelho (`configFormularios.ts`, `planoEnvio.ts`, `filaSupabase.ts`, RPC `alm_catalogo_mesclar_offline`): quando o mesmo material é cadastrado em dois aparelhos (ou num celular com a lista desatualizada), o envio da fila não trava mais em "duplicate key … uq_alm_catalogo_itens_sap_ativo" — junta com o item do servidor: completa os campos vazios, nos preenchidos vale o mais recente, e nenhuma foto se perde (a mais recente vira principal e a outra vai para as adicionais). Fotos adicionais que estavam na fila passam a apontar para o item existente.' },
  { data: '2026-11-26', resumo: 'Formulários offline — Rede Muda e Fim do Logoff da Meia-Noite (`redePatio.ts`, `filaSupabase.ts`, `planoEnvio.ts`, `saidaSegura.ts`, `App.tsx`): 1. A renovação da sessão passa a ter prazo (8 s; login 25 s) — antes, com Wi-Fi sem internet, ela ficava pendurada e travava salvar e sincronizar ("Comprimindo & Salvando…" e "Sincronizando…" eternos); 2. Sessão vencida sem rede não bloqueia: a gravação entra na fila de quem estava logado e sobe com token novo; 3. Recusa do servidor só segura o que depende dela, erro passageiro (5xx/429/tempo) fica pendente, e cada envio tem prazo; 4. Inventário (RPCs `_auditado`) e Cadastro de Itens gravam sem rede; 5. Retirado o logoff automático da meia-noite — a sessão segue até o "Sair", que tenta enviar a fila e avisa o que ficaria no aparelho; 6. Login mostra registros de outros usuários pendentes no aparelho e o ícone do app instalado mostra quantos aguardam envio.' },
  { data: '2026-11-25', resumo: 'Portaria & Segurança Patrimonial — Fotos + Assinatura em Equipamentos de Terceiros e Relatório Geral PDF Completo (`PortariaEquipamentos.tsx`, `PortariaHub.tsx`, `portariaApi.ts`, `exportPortariaPdf.ts`, `exportPortariaGeralPdf.ts`, `core.ts`, migration `20261125200000_port_equipamentos_fotos_assinatura.sql`): 1. No Controle de Entrada de Equipamentos e Ferramentas de Terceiros (`FRM.SGP-0011`), adicionada opção de fotos na entrada (câmera/galeria, comprimidas com `comprimirImagemUpload` antes de subir ao bucket privado `port-equipamentos`), assinatura digital opcional do responsável (`CampoAssinatura`), visualização em lightbox na listagem e inclusão da assinatura e fotos no comprovante PDF; 2. Na página geral da Portaria (`PortariaHub`), adicionado botão "Relatório Geral (PDF)" para dia único ou período, consolidando todas as informações completas (sem resumir), assinaturas e fotos de todos os formulários liberados do módulo, exibindo no Teste de Alcoolemia exclusivamente as quantidades consolidadas (sem expor pessoas).' },
  { data: '2026-11-25', resumo: 'Almoxarifado > Cadastro de Itens — Tag de Dias desde o Último Movimento (Giro MB51) (`ultimoMovimentoCatalogo.ts`, `ultimoMovimentoCatalogoApi.ts`, `UltimoMovimentoTag.tsx`, `CatalogoItemTile.tsx`, `CatalogoItemDetalhe.tsx`, `CadastroItensAlmox.tsx`, RPC `alm_ultimo_movimento_por_material`): adicionada tag com a quantidade de dias desde a última saída/consumo do material na MB51 (baixas 201–291 + transferências 311 para produção, ignorando entradas 101), com semáforo 30/90 dias (≤ 30d verde alto giro, 31–90d âmbar giro médio, > 90d vermelho baixo giro e neutro "Sem mov.") nos Cartões, na Tabela (coluna "Últ. Saída") e no Detalhe do item, além de filtro por faixa de giro e ordenação por alto giro ou itens mais parados.' },
  { data: '2026-11-25', resumo: 'Almoxarifado > Requisição no Balcão — Vínculo em Lote de "Doc. confere" (MB51) (`requisicaoBalcaoDocProvavel.ts`, `RequisicaoBalcao.tsx`): na aba "Exportadas · sem SAP" filtrada por "Doc. confere", adicionadas as ações "Selecionar todos e vincular" e "Vincular doc. SAP" na barra de seleção para gravar de uma só vez o documento SAP conferido linha a linha na MB51 em cada item/requisição (via `alm_req_balcao_importar_sap`, com confirmação prévia e registro no histórico de importações).' },
  { data: '2026-11-25', resumo: 'RH > ASE - Hora Extra — Alerta de Colaborador Já Incluído em Outra ASE na Mesma Data (`aseDuplicidade.ts`, `rhApi.ts`, `SeletorColaboradoresModal.tsx`, `RhAseHoraExtra.tsx`): ao montar ou editar uma ASE, o sistema verifica automaticamente outras ASEs ativas (Rascunho e Enviado, ignorando Canceladas e excluídas) da mesma data de execução e alerta em 3 pontos — badge com protocolo/setor/solicitante já no seletor de colaboradores (inclusive cadastro manual "Outro"), confirmação antes de incluir ou enviar (com nova consulta ao banco para pegar inclusões simultâneas entre gestores, permitindo prosseguir se intencional) e banner persistente + marcação na linha/card do colaborador (cobrindo também troca posterior da data).' },
  { data: '2026-11-24', resumo: 'Suprimentos > Análise de Cotações — Renegociação (Rodadas Sucessivas e Saving de Negociação): adicionado botão "Renegociar" nas propostas salvas (card da proposta e cabeçalho do fornecedor no Mapa Comparativo) para anexar novo PDF, imagem/print (com Ctrl+V e compressão obrigatória), planilha (XLSX/CSV) ou XML/JSON com nova precificação. A IA extrai a nova proposta, mescla com a rodada anterior (preservando itens não citados na renegociação parcial e transferindo automaticamente a seleção do mapa) e exibe antes de aceitar o comparativo de saving (porcentagem de diferença, delta unitário e delta total) item a item e consolidado. Ao aceitar, a rodada anterior fica salva como histórico inativo (`ativa = false`, `rodada`, `proposta_origem_id`, `substituida_por_id`, RPC `salvar_renegociacao_cotacao`) e o saving passa a aparecer no Card, Mapa Comparativo e Revisão de Pedidos.' },
  { data: '2026-11-19', resumo: 'Portaria & Segurança Patrimonial: usuários vinculados ao setor Portaria (`sector_id = 19`) passam a poder editar os registros do módulo durante o próprio dia em que foram realizados (inclusive a partir de outros aparelhos/usuários da equipe); após o encerramento do dia, apenas administradores podem alterar (RLS `port_pode_editar_no_dia` + `podeEditarRegistroPortaria`), preservando ações que atravessam a virada do dia (encerrar plantão em aberto e registrar saída de veículos/equipamentos). No Livro de Ocorrências, a foto da nota fiscal e as fotos do registro ficam opcionais no lançamento (podendo ser anexadas depois na edição) e a edição recarrega a versão mais recente do banco sem sobrescrever alterações de outros aparelhos pelo cache local.' },
  { data: '2026-11-18', resumo: 'Admin > Usuários > Monitoramento de IPs: captura server-side do IP real por usuário no login, na retomada de sessão e na troca de rede (via RPC `registrar_acesso_ip` lendo headers HTTP), com tabelas `core_acessos_ip`, `core_ips_confiaveis` (whitelist corporativa CIDR) e `core_usuarios_ips_conhecidos` (IPs confiáveis por usuário), view `vw_core_acessos_ip_monitor` e nova sub-visão de auditoria com alertas de acessos externos/desconhecidos, histórico de eventos e gestão de redes confiáveis.' },
  { data: '2026-11-03', resumo: 'Suprimentos > Ava. Fornecedor (nova, só admin até liberar): lançamento de ocorrências por fornecimento (OCF-DDMMYY-NN) com várias ocorrências no mesmo registro — categoria (prazo, entrega, qualidade, nota fiscal, custo, atendimento, SMS, meio ambiente, RS, conduta) e tipo por clique, gravidade, onde foi detectado, estrelas, impacto, tratativa e recado para o próximo comprador; POs com pendência de recebimento ou de NF aparecem prontos para registrar (ou dispensar). Avaliação anual FRM.SUP-0005 (AVF-DDMMYY-NN) com os pesos da planilha oficial, respostas sugeridas pelas ocorrências do período e PDF. Painel por fornecedor: pedidos e itens da ZL0132 × ocorrências, OTD, nota média e última avaliação; ficha do fornecedor com histórico e relatório em PDF para enviar ao fornecedor.' },
  { data: '2026-11-03', resumo: 'Pendências de Recebimento: o fornecedor da pendência passa a vir do PO na ZL0132, não do cabeçalho da conferência (que cobre vários POs). 21 de 32 pendências estavam com o fornecedor de outro PO e foram corrigidas.' },
  { data: '2026-11-03', resumo: 'Admin > Referência de Códigos SAP: terceiro cartão com o maior código de ativo (5 dígitos iniciados em 4) para o filtro incremental da extração.' },
  { data: '2026-11-03', resumo: 'Suprimentos > Central de Compras: após o número da solicitação do SISTEN vinculada à RM (SISTEN #...), exibe o nome do usuário que abriu a solicitação e permite clicar no número para abrir os detalhes da solicitação de compra em modal.' },
  { data: '2026-11-02', resumo: 'Admin > Equipes (nova, só admin): volumetria, cronoanálise (ritmo entre ações, tempos de ciclo, ações por hora) e indicadores de Almoxarifado (recebimento, cadastro, inventário, balcão, extraordinária, projetos) e Suprimentos (itens de RM em pedido, valor, lead time RM-pedido, tempo para assumir, cotações, propostas, mapa, chamados, diligenciamento e carteira de hoje), por dia, semana, mês ou período. Compara com o histórico (período anterior equivalente e média dos anteriores), nunca entre colegas. PDF da equipe (gestor) e individual (entregue ao colaborador) com gráficos de evolução, plano de ação e assinaturas. Dados pela função adm_equipes_eventos.' },
  { data: '2026-11-02', resumo: 'Mapa de cotação > Menor compra: preço gross do pedido em destaque (valor efetivo da ZL0132) e líquido embaixo; número da NF e, com as notas da ZL0136 (NF-e e CT-e de frete), o custo de aquisição da compra passada na mesma base da oferta (nota + DIFAL + frete − crédito PIS/COFINS). A comparação com a melhor oferta usa custo × custo (sem NF, gross × preço cotado) e mostra se a oferta está melhor ou pior; botão ver detalhes com notas, memória e comparação. Notas lidas pela função sup_notas_dos_pedidos (Suprimentos, Financeiro, Contabilidade, Controladoria e admin).' },
  { data: '2026-11-02', resumo: 'Mapa de cotação: cada célula ganha, pequeno no fim, o custo total de aquisição por unidade (uso e consumo: preço + IPI + DIFAL + frete − crédito PIS/COFINS; no detalhe, o valor para industrialização) e o preço líquido do Exportar SAP (mesmo cálculo da coluna Preço Líq., motor da Calc Impostos), com botão "memória" que mostra e copia a memória de cálculo dos dois. Só informativo: não muda o vencedor.' },
  { data: '2026-11-02', resumo: 'Nova Solicitação de compra: item sem código SAP não é mais enviado, inclusive Item Genérico (que passa a exigir o código SAP de referência). O envio para e oferece procurar o item no catálogo SAP ou abrir o cadastro do item, mantendo o rascunho. Serviço segue sem código.' },
  { data: '2026-11-02', resumo: 'Inventário Cíclico: lista separada por data com filtro (hoje, ontem, 7 e 30 dias, período); "Com divergência" e a etiqueta de divergentes abrem a tabela das divergências (contado × sistema, diferença, causa, quem contou), com Ver inventário e Abrir inventário de recontagem para os itens marcados; contagem divergente pode ser fechada sem recontar (fica aguardando decisão); com foto, a contagem não oferece trocar a foto.' },
  { data: '2026-10-31', resumo: 'Inventário Cíclico: contar não depende mais de rodada liberada pela gestão nem da confirmação de "sem movimentação"; sem rodada, compara com a ZL0024 atual. Em divergência, a tela mostra a hora da importação da ZL0024 e pede para avisar a gestão. Data de validade com opção "Não se aplica".' },
  { data: '2026-10-31', resumo: 'Cadastro de Itens no celular: sem indicadores e descrição, título curto; Adicionar Item abre só pelo botão (tela cheia, resultados abaixo do campo); busca filtra enquanto digita e filtros recolhidos em "Filtros"; itens em cartões, um por linha, com detalhe ao tocar (Editar, Contar, Etiqueta). Atalho Contar põe o item no inventário cíclico avulso do dia e abre a mesma contagem auditada. Leitura do QR da etiqueta mostra a última contagem do inventário (data, resultado e quem contou).' },
  { data: '2026-10-31', resumo: 'Recebimento de itens: botão por item abre subjanela opcional para múltiplos lotes com validades distintas. Dados preservados em rascunhos, consulta e edição, com histórico de alterações e inclusão nos relatórios Excel/PDF.' },
  { data: '2026-10-31', resumo: 'Cadastro de Itens: lista opcional de múltiplos lotes, cada um com validade própria, antes da observação. Permite adicionar/remover linhas e preserva os pares antigos e os demais lotes em atualizações parciais. Não altera a etiqueta.' },
  { data: '2026-10-31', resumo: 'Cadastro de Itens: lote e data de validade opcionais nos formulários de inclusão e edição, com persistência no catálogo. Campos não incluídos na etiqueta.' },
  { data: '2026-10-31', resumo: 'Inventário Cíclico: reserva exclusiva de material × depósito desde a seleção, com indicação do responsável/inventário, renovação e expiração do rascunho; proteção transacional contra seleções simultâneas e liberação ao encerrar/remover o item ou excluir/concluir o inventário. Seleção em lote, sugestão rápida e QR respeitam a reserva.' },
  { data: '2026-10-31', resumo: 'Inventário Cíclico: sugestão de escopo por tempo opcional em minutos, horas, turnos ou dias; preparação com solicitação de nova ZL0024 à gestão, hora da extração e corte documentado; referência de saldo por rodada, validade e bloqueio por movimentações pendentes; causa provável obrigatória nas recontagens e no encerramento antecipado, com rastreabilidade nos relatórios. Causas declaradas não substituem investigação nem ajuste autorizado no SAP.' },
  {
    data: '2026-10-17',
    resumo: 'Planejamento > Formulário Aqui TEN Melhoria! (Kaizen) e Almoxarifado > Localização no Estoque (`plan_kaizen`, `AquiTenMelhoriaView.tsx`, `KaizenForm.tsx`, `KaizenDetalheModal.tsx`, `exportKaizenPdf.ts`, `planKaizenApi.ts`, `CadastroItensAlmox.tsx`, `pages.ts`, `App.tsx`, `diretrizes.ts`): 1. Implementado o formulário Aqui TEN Melhoria! (Kaizen — FRM.ENG-0017) no módulo Planejamento, com fluxo de registro de desperdícios/problemas, causa raiz, melhorias implantadas, resultados, fotos de campo comprimidas e validação de implantação pelo Responsável pelo Setor; 2. Exportação de dossiê Kaizen em PDF com fotos e dados de auditoria; 3. Suporte offline com fila e sincronização automática; 4. Almoxarifado: adicionado filtro por localização física no estoque no Catálogo de Itens ZL0024; 5. Mapa de módulos e páginas atualizado.',
  },
  {
    data: '2026-10-08',
    resumo: 'Almoxarifado > Importação ZL0024 — Inclusão da Coluna Posição de Estoque / Pos.dpst. (`sap_zl0024_stk`, `localDb.ts`, `types.ts`, `database.types.ts`, `Estoque.tsx`, `importZL0024.test.ts`, `20261008133000_add_posicao_estoque_to_sap_zl0024_stk.sql`, `diretrizes.ts`): 1. Adicionada coluna `posicao_estoque` na tabela `sap_zl0024_stk` e na view `estoque` no Supabase (`supabase-sisten`), representando a localização física do item nas prateleiras; 2. Lógica de importação (`importZL0024Raw` e `ESTOQUE_COLUMNS`) atualizada para ler a nova coluna SAP "Pos.dpst." com suporte a fallbacks tolerantes ("posição_estoque", etc.); 3. Visualização de Estoque (`Estoque.tsx`) atualizada para exibir a coluna "Pos. Depósito", indexar no filtro de busca por termos e incluir na exportação XLSX; 4. Migration e testes unitários criados e validados.',
  },
  {
    data: '2026-10-08',
    resumo: 'Almoxarifado > Abrir RM — Exclusão de Solicitações de Serviço da Fila de Abertura de RM (`almoxarifadoRm.ts`, `AbrirRm.tsx`, `localDb.ts`, `solicitacoesTabelaHelpers.ts`, `almoxarifadoRm.test.ts`, `diretrizes.ts`): 1. Solicitações de compra do tipo "Serviço" (`tipo_compra = "Serviço"`) não geram requisição de materiais no almoxarifado e foram excluídas da fila de "Abrir RM" (`ehSolicitacaoServico`, `ehElegivelAbrirRm`); 2. Desativada notificação de "Abrir RM: nova demanda" para compras de serviço aprovadas pelo gestor; 3. Central de Solicitações atualizada para exibir badge "Aprovada" em compras de serviço aprovadas em vez de "Aguardando RM"; 4. Testes unitários adicionados e validados.',
  },
  {
    data: '2026-10-08',
    resumo: 'Almoxarifado > Abrir RM — Mapeamento do Setor Segurança para Código SEGT no Campo Z / ZZKOKRS (`almoxarifadoRm.ts`, `almoxarifadoRm.test.ts`, `sectors.ts`, `diretrizes.ts`): 1. Atualizada a regra de conversão de `campoZRm` na exportação e pré-visualização da planilha de abertura de RM para atribuir "SEGT" em vez de "SEGU" às solicitações originadas pelo setor Segurança (id 13 ou área "SEGU"); 2. Atualizado o cadastro base de setores (`sectors.ts`) com `sap_area_code: \'SEGT\'`; 3. Cobertura de testes unitários atualizada e validada.',
  },
  {
    data: '2026-10-07',
    resumo: 'Suprimentos > Central de Compras — Filtro por Balão de Vencidos e Quebra de Texto na Observação em "Sem MIGO" (`DiligenciamentoSemMigoTable.tsx`, `diligenciamento.ts`, `diligenciamento.test.ts`, `diretrizes.ts`): 1. O balão de estatística de "Vencidos" agora é interativo e filtra a tabela/cartões para exibir apenas os itens com previsão de entrega vencida ao ser clicado, com realce visual de seleção, contador atualizado e opção de remoção do filtro pelo próprio balão ou barra de aviso; 2. O balão de "Sem previsão" e "Pendentes" também suportam alternância rápida de filtro; 3. O campo de Observação foi convertido para textarea com suporte a quebra de texto (wrap) e ajuste dinâmico de altura, permitindo visualizar e editar textos longos e notas por completo sem truncamento horizontal.',
  },
  {
    data: '2026-10-05',
    resumo: 'Solicitações > Nova Solicitação de Compras — Suporte a Quantidades Fracionárias / Dízimas (`NewRequest.tsx`, `solicitacoes.ts`, `solicitacoes.test.ts`, `AbrirRm.tsx`, `Aprovacoes.tsx`, `RequestDetailPanel.tsx`, `RequestDetailsModal.tsx`, `exportCompraPdf.ts`, `diretrizes.ts`): 1. Campo de quantidade dos itens na criação de solicitação de compras atualizado para permitir a digitação de dízimas/fracionários (ex.: 0,35, 1,5), aceitando vírgula ou ponto sem bloqueio nativo do browser; 2. Implementada função `normalizarQuantidadeSolicitacao` para converter e higienizar com segurança entradas decimais para float nativo antes da persistência no banco; 3. Formatação visual padronizada com `formatQtd` em todo o ciclo de vida da solicitação (Aprovações, Detalhes, Painel Lateral, Exportação PDF e Abertura de RM no Almoxarifado).',
  },
  {
    data: '2026-10-05',
    resumo: 'Suprimentos > Pendências — Nova Subpágina de RNC e Indicadores por Aba (`PendenciasRecebimentoRnc.tsx`, `PendenciasSubnav.tsx`, `RecebimentoAlmox.tsx`, `pendenciasRecebimento.ts`, `pendenciasRecebimentoApi.ts`, `supPendenciasApi.ts`, `pages.ts`): 1. Nova subpágina "RNC" em Pendências de Suprimentos (`/suprimentos/pendencias-recebimento-rnc`), permitindo aos compradores e coordenação acompanhar diretamente os itens de recebimento que viraram Não Conformidade (NCR) e suas tratativas com fornecedor; 2. Barra de subpáginas unificada (`PendenciasSubnav`) agora integra Processamento de NF, Recebimento e RNC, exibindo contadores em tempo real de itens aguardando ação em cada aba; 3. No Almoxarifado, aba de Não Conformidades organizada entre "Pendências com Suprimentos" e "RNC", com indicação clara do fluxo de resolução.',
  },
  {
    data: '2026-10-02',
    resumo: 'Suprimentos > Pendências > Recebimento + Almoxarifado > Devolutivas de Suprimentos (`PendenciasRecebimento.tsx`, `DevolutivasSuprimentos.tsx`, `PendenciaRecebimentoCartao.tsx`, `PendenciasSubnav.tsx`, `pendenciasRecebimento.ts`, `pendenciasRecebimentoApi.ts`, migration `20261002120000_sup_pendencias_recebimento.sql`): 1. Divergência na conferência do recebimento (avaria, falta, excedente, material errado, sem pedido) ou item marcado como entrega parcial abre automaticamente uma pendência PRE-DDMMYY-NN por PO × item × motivo; NCR avulsa com PO também abre; quem cria é o banco (triggers adiadas para o commit), então a conferência gravada offline gera a pendência quando sobe, e falha na pendência nunca impede a gravação do recebimento; 2. A pendência é atribuída ao comprador do PO — quem colocou o pedido no SAP (`criado_por_pedido` da ZL0132 → `sup_compradores`), com fallback para o grupo de compradores da RC quando o criador está inativo; sem comprador, coordenação/admin são avisados para atribuir; 3. Nova subpágina "Recebimento" em Pendências (`/suprimentos/pendencias-recebimento`, barra de subpáginas compartilhada com Processamento de NF): lista agrupada por PO, filtros (status, só as minhas, motivo, comprador, busca), indicadores (aguardando você, atrasadas +48 h, aguardando almox, sem comprador), devolutiva individual, por PO ou em lote com decisões por motivo (receber o parcial mantendo ou encerrando o saldo, assumir a NC, devolver para reposição, recusar, aceitar excedente/substituto, vincular a outro PO, outra tratativa) + orientação escrita, reatribuir e cancelar com motivo; 4. No hub do Almoxarifado, card "Devolutivas de Suprimentos": o almoxarifado vê a decisão com a instrução do que fazer e confirma a execução (também em lote e sem rede, via fila); 5. Notificações em cada movimentação — abertura (comprador), devolutiva (quem conferiu), execução (comprador), reatribuição (novo comprador) — com link direto para o item; a tratativa entra nas ações da NCR, que passa a "em tratativa" na decisão e a "resolvida" quando todas as pendências dela fecham.',
  },
  {
    data: '2026-10-01',
    resumo: 'Formulários > Almoxarifado — Edição de Recebimento Aberta a Todos os Usuários (`RecebimentoAlmox.tsx`, migration `20260930201000_alm_recebimento_edicao_qualquer_usuario.sql`): 1. Edição de ficha cega de volumes (RCV) e conferência de itens (RCM) liberada para qualquer usuário logado com acesso ao módulo, mantendo a gravação detalhada do log campo a campo em `alm_receb_alteracoes` (quem, quando, de/para) através das RPCs transacionais; 2. Exclusão lógica (`excluido`) permanece restrita exclusivamente ao autor do registro ou administrador, protegida tanto na UI (`podeExcluir`) quanto via trigger de segurança (`alm_receb_guarda_exclusao`) e RLS no Supabase.',
  },
  {
    data: '2026-10-05',
    resumo: 'Produção > Plano de Expedição GW — Seleção Padrão da Semana Atual do Calendário (`ProducaoPlanoExpedicao.tsx`, `diretrizes.ts`): 1. Abertura inicial do Plano de Expedição configurada para selecionar dinamicamente a semana ISO atual do calendário (`getISOWeek(new Date())`) no seletor de "Semana de programação" da aba Relatório; 2. O filtro de torres foi inicializado vazio para exibir por padrão todas as torres programadas para a semana atual; 3. Mantida a preservação da semana selecionada pelo usuário ao recarregar dados se ela constar no plano.',
  },
  {
    data: '2026-10-01',
    resumo: 'Solicitações > Central de Solicitações — Abertura Padrão na Aba "Todas", Filtro de Status em "Todas" e Busca Abrangente (`SolicitacoesCentral.tsx`, `solicitacoesCentral.ts`, `solicitacoesCentral.test.ts`, `diretrizes.ts`): 1. Abertura inicial da Central de Solicitações e seu cache reativo configurados para abrir na aba "Todas" (para todos os perfis com acesso a ela) e com o filtro de Status setado como "Todas" por padrão, exibindo o panorama completo do sistema; 2. A barra de busca textual foi aprimorada com o motor universal de palavras-chave (`extrairPalavrasChave` e `casarTokens`), permitindo buscar simultaneamente por código/número da solicitação (com ou sem #), número da RM SAP (`linked_rm_number`), código SAP de materiais de itens (`it.sap_code`), descrição de itens, título, justificativa, solicitante, setor ou qualquer palavra-chave composta; 3. Suíte de testes unitários atualizada e validada.',
  },
  {
    data: '2026-10-01',
    resumo: 'Almoxarifado > Abrir RM — Mapeamento do Setor Facilities para Código ADMI no Campo Z / ZZKOKRS (`almoxarifadoRm.ts`, `almoxarifadoRm.test.ts`, `sectors.ts`, `diretrizes.ts`): 1. Atualizada a regra de conversão de `campoZRm` na exportação e pré-visualização da planilha de abertura de RM para atribuir "ADMI" em vez de "FACI" às solicitações originadas pelo setor Facilities (id 3); 2. Atualizado o cadastro base de setores (`sectors.ts`) e o banco Supabase (`sectors.sap_area_code = \'ADMI\'`) garantindo consistência com o padrão exigido pelo SAP para centros de custo/áreas administrativas; 3. Cobertura de testes unitários atualizada e validada.',
  },
  {
    data: '2026-09-30',
    resumo: 'Suprimentos > Rastreio de Compras — Cards de KPI Interativos e Filtros de "Sem PO" e "Atrasados" (`RastreioCompras.tsx`, `rastreio.ts`, `rastreio.test.ts`, `diretrizes.ts`): 1. Os 5 cartões de KPI (Registros, Sem PO, No prazo, Atrasados, Entregues) agora são clicáveis e filtram a tabela interativamente, com destaque visual ativo (anel de foco, fundo e badge "Filtrado") e alternância fácil (toggle off ao clicar novamente ou clicar em Registros para limpar); 2. Adicionados seletores dedicados na barra de filtros para "PO" (Todos / Sem PO / Com PO) e "Prazo" (Todos / Atrasados / No prazo / Entregues), sincronizados com os cartões; 3. Adicionados chips de filtro ativo com remoção rápida no topo da tabela; 4. Cobertura com testes unitários em `rastreio.test.ts` para `isSemPo` e filtros combinados de PO e Prazo.',
  },
  {
    data: '2026-09-30',
    resumo: 'SSMA > Ficha de EPI — Nova aba "Saídas do estoque" (`ConsumoEstoqueEpi.tsx`, `consumoEstoqueEpi.ts`, `consumoEstoqueEpiApi.ts`, `consumoEstoqueEpiExport.ts`, `SsmaFichaEpiView.tsx`, `diretrizes.ts`): 1. Criada a análise do que realmente saiu do estoque, exclusivamente do depósito 0002 (EPIs + Consumíveis), lida da MB51 (`sap_mb51_mov`) e do saldo da ZL0024 (`sap_zl0024_stk`) — independente da Análise de consumo, que vem das fichas entregues. 2. Saída = baixa de consumo (TMV 201/221/231/241/251/261/281/291) líquida do estorno (par 202/222/…); transferência (311/312), entrada e devolução a fornecedor não contam. 3. Filtros: período (janela termina na última data da MB51, para base desatualizada não diluir a média), finalidade da baixa (texto do cabeçalho do documento: separa "BAIXA EPIs" de "BAIXA MATERIAIS") e palavras-chave em chips. 4. Indicadores (valor e unidades saídas, itens com saída, lançamentos, valor em estoque, itens sem saída), gráficos de itens que mais saíram e saída por mês com rótulos, tabela por item (saldo, saída, valor, média mensal, cobertura em dias, última saída) com opção de incluir itens sem saída, detalhe por item com cada lançamento (documento, PEP, finalidade) e exportação XLSX do recorte. 5. Leitura direta, sem migration: MB51 e ZL0024 têm SELECT liberado a usuários autenticados.'
  },
  {
    data: '2026-09-30',
    resumo: 'SSMA > Ficha de EPI — Análise de Consumo e Detalhamento por Colaborador (`AnaliseConsumoEpi.tsx`, `ConsumoColaboradorModal.tsx`, `fichaEpi.ts`, `fichaEpi.test.ts`, `ssmaFichaEpiApi.ts`, `diretrizes.ts`): 1. Implementado modal analítico `ConsumoColaboradorModal` para drilldown de consumo individual de EPIs com filtros, busca e badges visuais de trocas precoces; 2. Na API e modelo analítico (`fichaEpi.ts`, `ssmaFichaEpiApi.ts`), adicionada a função `detalharColaborador` cruzando datas de entrega, códigos e descrições SAP (`materials`), cálculo de duração mediana e previsão de reposição; 3. Cobertura com testes unitários em `fichaEpi.test.ts` (35 testes passando com 100% de sucesso).',
  },
  {
    data: '2026-09-30',
    resumo: 'Produção > Plano de Expedição GW — Edição Inline de Semanas, Torres e Tramos (`ProducaoPlanoExpedicao.tsx`, `diretrizes.ts`): 1. Permitida a edição inline das colunas de Semana (W1 a W53), Torre (input numérico > 0) e Tramo (T5 a T1) no modo Dados do Plano de Expedição (/producao/expedicao/dados); 2. Implementados controles reativos com atualização otimista instantânea e persistência via `atualizarPlanoExpedicao`, reordenando automaticamente as linhas e agrupamentos por semana e torre; 3. Exemplo operacional corrigido: registro de T1 da Torre 2 (ID 3158) carregado em 18/09/2026 reclassificado da W38 para a W37.',
  },
  {
    data: '2026-09-30',
    resumo: 'Administração > Gestão de Usuários — Regra da Tag de Novo Usuário (`AdminPanel.tsx`, `loginSemEmail.ts`, `loginSemEmail.test.ts`, `diretrizes.ts`): 1. Definida a regra para a tag/selo de "Novo" no Diretório de Usuários: a tag é exibida exclusivamente para colaboradores cadastrados há no máximo 8 dias a partir de `created_at`; após esse período de 8 dias, a tag é removida automaticamente; 2. Implementada a constante `DIAS_LIMITE_NOVO_USUARIO = 8` e a função `ehNovoUsuario(createdAt)` em `loginSemEmail.ts`; 3. Atualizado o filtro rápido "Novos" e seu contador para refletir estritamente colaboradores dos últimos 8 dias; 4. Cobertura com testes unitários cobrindo colaboradores cadastrados hoje, dentro do limite de 8 dias, além do limite (> 8 dias) e casos de borda.',
  },
  {
    data: '2026-09-30',
    resumo: 'Produção > Controle de Entrega — Correção useMemo no Modal e Novo Status "Em Branco Pendente" (`ModalDetalheTramoEntrega.tsx`, `TorresEntregaVisual.tsx`, `producaoEntrega.ts`, `producaoEntrega.test.ts`, migration `20260930090000_status_pendente_prod_tramos_entrega.sql`): 1. Corrigido erro de execução (ReferenceError: useMemo is not defined) em `ModalDetalheTramoEntrega.tsx` através da importação explícita de `useMemo` do React; 2. Criada a nova categoria e status "Em Branco Pendente" (`pendente`), com acabamento em cilindro perolado/branco metálico e etiqueta visual de status; 3. Atualizados todos os tramos a partir da torre 16 que estavam incorretamente em saw02 para "pendente" (268 tramos atualizados no banco Supabase), limpando a fila real de WIP e indicadores de gargalo da fábrica; 4. Adicionado badge contador de "Em Branco Pendente" na legenda oficial da fábrica e indicador "○ Pendente" nos cilindros; 5. Testes unitários atualizados com 100% de aprovação.',
  },
  {
    data: '2026-09-29',
    resumo: 'Produção > Controle de Entrega — Edição de Tramos, Permuta entre Torres e Ajuste de Números de Série (`TorresEntregaVisual.tsx`, `ModalDetalheTramoEntrega.tsx`, `ModalGerenciarTramosEntrega.tsx`, `producaoApi.ts`, `producaoEntrega.ts`, `producaoEntrega.test.ts`, `diretrizes.ts`): 1. Implementada a funcionalidade de editar os tramos no Controle de Entrega (/producao/entrega), permitindo ajustar qual tramo pertence a qual torre ou alterar o número de série da peça física; 2. Modal do Tramo (`ModalDetalheTramoEntrega.tsx`): adicionada seção de "Associação da Torre & Identificação do Tramo" permitindo alterar a Torre (1-69), a Posição (T1 a T5) e a Série com detecção em tempo real de conflitos e aviso visual de permuta automática; 3. Modal Geral de Gestão (`ModalGerenciarTramosEntrega.tsx`): acessível via novo botão "Editar Tramos" na barra superior, com tabela filtrável por subprojeto/posição, edição inline do número de série e aba dedicada de "Permuta Direta (Trocar 2 Tramos)" para troca atômica entre quaisquer duas peças da fábrica; 4. Na API (`producaoApi.ts`), criadas as funções `reassociarOuTrocarTramoEntrega` e `permutarDoisTramosEntrega` com algoritmo em 3 etapas para realizar a permuta (swap) segura respeitando a restrição única (projeto, torre_numero, tramo) do Supabase; 5. Testes unitários atualizados em `producaoEntrega.test.ts` (8/8 passando).',
  },
  {
    data: '2026-09-29',
    resumo: 'Suprimentos > Central de Compras / Sem MIGO (`DiligenciamentoSemMigoTable.tsx`, `diligenciamento.ts`, `diligenciamento.test.ts`, `types.ts`, `diretrizes.ts`): Inserida a coluna de Observação na visualização "Sem MIGO" (Diligenciamento) tanto na tabela agrupada por PO quanto na tabela por item (flat), nos cartões mobile e na barra de ações em lote. Permite ao comprador visualizar e editar notas/observações do item com salvamento instantâneo via `localDb.updateBuyerFields` sincronizado com `sap_me5a_rc` (obs_comprador).',
  },
  {
    data: '2026-09-29',
    resumo: 'Administração > Gestão de APIs & IA — Ordem de Prioridade e Fallback Dinâmico de Provedores e Modelos (`ApiManagement.tsx`, `PromptsIaSection.tsx`, `iaPromptsApi.ts`, `iaPromptsApi.test.ts`, `extrair-cotacao`, `vincular-cotacao-ia`, `diretrizes.ts`): 1. Interface interativa na Gestão de APIs (/admin/apis) sob "Prompts e Ordem de Prioridade das IAs": o administrador pode escolher qual modelo usar primeiro e reordenar a sequência de execução (ex: Google Gemini primeiro e DeepSeek no OpenRouter em segundo, ou vice-versa) através de botões de subir/descer e controle de inclusão na cadeia; 2. Presets rápidos de 1 clique: Gemini ➔ DeepSeek ➔ OpenAI, DeepSeek (OpenRouter) ➔ Gemini, e Somente Gemini; 3. Modelos customizáveis por provedor: inputs com datalist de sugestões rápidas (gemini-3.6-flash, deepseek/deepseek-v4-flash, gpt-5.6-luna) persistidos em ops_ia_prompts.parametros com versionamento automático; 4. Execução dinâmica nas Edge Functions: `extrair-cotacao` e `vincular-cotacao-ia` lêem a ordem e os modelos configurados na tabela e realizam as chamadas no encadeamento definido com controle inteligente de orçamento de tempo; 5. Testes unitários para normalização de parâmetros e garantia de integridade da fila de fallback.',
  },
  {
    data: '2026-09-29',
    resumo: 'RH > Treinamentos — Hub Integrado 360º de Indicadores de Treinamentos (`RhRelatorioTreinamentos.tsx`, `rhPlanoTreinamentosViewModel.ts`, `rhPlanoTreinamentosExport.ts`, `rhPlanoTreinamentosViewModel.test.ts`, `rhPlanoTreinamentosExport.test.ts`, `diretrizes.ts`): 1. Reconstrução completa da tela de Indicadores de Treinamentos (/rh/relatorio-treinamentos) em arquitetura 360º integrando Execução de Turmas, Cronograma Orçamentário e Matriz de Conformidade/NRs da fábrica e obra; 2. Abas temáticas: Visão Executiva Geral (cumprimento do plano, % conformidade geral de colaboradores aptos, HHT, desvio orçamentário e atenção operacional), Gestão Orçamentária & Custos (desembolso realizado vs cronograma previsto e detalhamento de custos por treinamento), Matriz & Conformidade (taxa de aptidão por área/setor da fábrica e alertas nominais de vencimento), e Tabela Analítica de eventos com busca textual; 3. Eliminação de dízimas e arredondamento integral de indicadores monetários, percentuais, homem-hora (HHT) e horas totais; 4. Exportação executiva em PDF sintetizado (1-2 páginas padrão corporativo TEN) e exportação analítica multi-abas em Excel.',
  },
  {
    data: '2026-09-29',
    resumo: 'Almoxarifado > Formulários — Cadastro de Itens e Catálogo de Consumíveis com Fotos (`CadastroItensAlmox.tsx`, `almoxCatalogoApi.ts`, `almoxCatalogoApi.test.ts`, `NewRequest.tsx`, `Attachments.tsx`, `RecebimentoAlmox.tsx`, `Formularios.tsx`, `pages.ts`, `App.tsx`, `20260929140000_create_alm_catalogo_itens.sql`, `diretrizes.ts`): 1. Novo formulário operacional FRM.ALM-0016 sob /formularios/almoxarifado-cadastro-itens trazendo materiais consumíveis com saldo positivo na ZL0024 (sap_zl0024_stk), cruzando com a taxonomia de Níveis 1 e 2 de cadastro_grupo_mercadoria e excluindo materiais de projeto (prefixo 100000...); 2. Captura e vínculo de fotos: suporte a câmera no mobile (capture="environment"), galeria de arquivos e Ctrl+V da área de transferência, com compressão obrigatória (Regra 1 AGENTS.md) e código de registro no formato CAT-DDMMYY-NN (Regra 2); 3. Integração com Solicitação de Compras (NewRequest.tsx): itens escolhidos com foto cadastrada no catálogo exibem miniatura com botão de visualização em alta resolução e CTA de 1 clique para vincular a foto aos anexos da solicitação; 4. Banco de Imagens em Compras (Attachments.tsx): modal "Buscar imagem" indexa fotos do catálogo do almoxarifado junto com o Book de EPIs e anexos anteriores; 5. Governança e Acessos: novo módulo nasce restrito a administradores por padrão (defaultRoles: ["admin"], Regra 3).',
  },
  {
    data: '2026-09-29',
    resumo: 'RH > Matriz de Treinamentos por Cargo e Colaborador (`RhMatrizTreinamentos.tsx`, `rhMatrizTreinamentosApi.ts`, `rhMatrizTreinamentosImport.ts`, `rhMatrizTreinamentosViewModel.ts`, `diretrizes.ts`): 1. Implementação da visualização em matriz cruzando colaboradores e catálogo de treinamentos com paginação, filtros, busca e exportação para Excel; 2. Gestão de status de capacitação (apto, vencido, pendente, não aplicável) com cálculo de validade e importação de requisitos por cargo; 3. Qualidade: implementação de suporte e sincronização offline com service worker, fila de pendências locais e status de rede.',
  },
  {
    data: '2026-09-28',
    resumo: 'Almoxarifado > Inventário Cíclico — Exclusão de Inventários Criados por Administradores (`inventarioCiclico.ts`, `inventarioCiclico.test.ts`, `inventarioCiclicoApi.ts`, `InventarioCiclico.tsx`, `20260928210000_alm_inv_excluir_admin.sql`, `diretrizes.ts`): 1. Permissão de exclusão para administradores: usuários com perfil admin agora podem excluir qualquer inventário cíclico criado, mesmo que já possua contagens registradas ou esteja concluído; 2. Segurança e governança: o autor não-admin continua restrito a excluir apenas enquanto nenhum item do inventário tiver contagem registrada; 3. Interface: adicionado botão de exclusão rápida (com confirmação e isolamento de evento) nos cartões da listagem de inventários e atualizado o botão de exclusão na tela de detalhes (`VistaInventario`), com mensagens contextuais de confirmação; 4. Banco de Dados: atualizada a RPC `alm_inv_excluir` para flexibilizar a trava de contagens registradas quando o executor possuir a role admin (`public.has_role(\'admin\')`); 5. Cobertura de testes unitários adicionada para `podeExcluirInventario`.',
  },
  {
    data: '2026-09-28',
    resumo: 'Suprimentos > Rastreio de Compras — Integração Direta de Dados da Sem MIGO e Coluna de Transportadora (`rastreio.ts`, `rastreio.test.ts`, `RastreioCompras.tsx`, `RastreioTable.tsx`, `RastreioDetailModal.tsx`, `diretrizes.ts`): 1. Eliminação da necessidade de preenchimento manual de previsão: removido o botão "Preencher previsão pela Bahia Sul" / "Atualizar previsão" no modal de detalhes (`RastreioDetailModal.tsx`), tornando a exibição dos dados da transportadora estritamente informativa; 2. Previsão e transportadora refletem diretamente o que já vem da tela Sem MIGO (`montarSemMigoDadosMap`): itens vinculados à Bahia Sul via CTe ou com dados preenchidos no diligenciamento têm sua transportadora, previsão e CTes integrados automaticamente no `RastreioRow`; 3. Adicionada coluna "Transportadora" na tabela de Rastreio de Compras (desktop e cards mobile), com suporte a ordenação, busca textual e exportação para Excel e PDF; 4. Adicionado campo "Transportadora" no grid de detalhes do item no modal (`RastreioDetailModal.tsx`).',
  },
  {
    data: '2026-09-28',
    resumo: 'Admin > Governança de Acessos, Novos Módulos e Gestão de Usuários (`pages.ts`, `pages.test.ts`, `PageAccessModal.tsx`, `BulkPageAccessModal.tsx`, `AdminPanel.tsx`, `AGENTS.md`, `diretrizes.ts`): 1. Cadastro de novos usuários: os módulos de Qualidade e SSMA deixam de ser liberados por padrão para usuários comuns/visualizadores (`defaultRoles: ["admin"]`); 2. Regra de Governança para novos módulos (AGENTS.md): novos módulos, páginas ou formulários no SISTEN nunca devem nascer com liberação universal (`*`), nascendo desmarcados por padrão com concessão granular pelo administrador via Gestão de Acessos; 3. Gestão de Acessos: adicionados botões no cabeçalho de cada módulo em `PageAccessModal.tsx` e `BulkPageAccessModal.tsx` para selecionar todos os itens, desmarcar todos os itens e restaurar o padrão do perfil com 1 clique; 4. Gestão de Usuários (`AdminPanel.tsx`): novo filtro rápido de "Novos" permitindo listar e ordenar colaboradores cadastrados recentemente (últimos 30 dias).',
  },
  {
    data: '2026-09-24',
    resumo: 'Suprimentos > Central de Compras — Filtro de Seleção Múltipla por Pedido de Compra (PO) (`Compras.tsx`, `diretrizes.ts`): 1. Implementado novo filtro de seleção múltipla padronizado (`MultiSelectFilter`) por número de Pedido de Compra (PO) na barra de ferramentas da Central de Compras (`Compras.tsx`), posicionado ao lado do filtro de RM; 2. O filtro indexa dinamicamente todos os números de PO disponíveis nos registros enriquecidos (`documento_compra` / `pedido`), com suporte a busca interna, ordenação alfanumérica e saneamento automático (`useSaneamento`); 3. Integração reativa com os demais filtros (RM, comprador, status, alertas, promessa e abas Todos / Sem MIGO / Contrato) e redefinição da paginação incremental de renderização (`visibleCount`); 4. Validação completa com suíte de testes unitários aprovada (1578 testes).',
  },
  {
    data: '2026-09-23',
    resumo: 'Suprimentos > Pendências de Processamento — Sincronização Automática de Status com Minhas Solicitações (`supPendenciasApi.ts`, `supPendenciasProcessamento.ts`, `supPendenciasProcessamento.test.ts`, `diretrizes.ts`): 1. Identificada causa raiz em que chamados com 100% das notas concluídas em Pendências de Processamento permaneciam como "Aberta" em Minhas Solicitações (a baixa gravava apenas em `sup_pend_processamento_nf`, sem transicionar `core_solicitacoes`); 2. Implementada função pura `derivarStatusChamadoPendencias` e sincronização bidirecional em `sincronizarStatusChamado`: se todas as notas do chamado estiverem baixadas, o chamado transiciona automaticamente para "resolvido"; havendo baixa parcial, transiciona para "em_atendimento"; ao reabrir nota, reverte conforme o estado; 3. Integrada sincronização automática em `concluirPendencia`, `concluirPendenciasEmLote`, `reabrirPendencia` e conferência retroativa em `listarPendenciasAgrupadas`; 4. Sincronizados no Supabase os chamados legados com notas concluídas (#3001033 e outros), alinhando o status em Minhas Solicitações; 5. Testes unitários atualizados e aprovados.',
  },
  {
    data: '2026-09-23',
    resumo: 'Almoxarifado > Projetos — Correção de Salvamento de Status na Matriz de Autonomia (`PainelVisaoGeral.tsx`, `Projetos.tsx`, `MatrizAutonomiaKits.tsx`, `diretrizes.ts`): 1. Corrigida falha em tempo de execução ("Cannot read properties of undefined (reading \'id\')") ao salvar status ou número de série de células na Matriz de Autonomia de Kits pela aba Visão Geral; 2. O componente `PainelVisaoGeral.tsx` passou a receber e repassar a prop `user: Profile` para `<MatrizAutonomiaKits />`, garantindo que o usuário logado seja identificado no log de auditoria operacional; 3. Adicionada tratativa defensiva em `MatrizAutonomiaKits.tsx` para garantir fallback gracioso caso a propriedade `user` esteja ausente.',
  },
  {
    data: '2026-09-23',
    resumo: 'Financeiro > Faturamento GW Jacobina — Exibição por Cadastro de Torres no Financeiro e Avanço Sequencial no Geral (`FinFaturamentoGwjaco.tsx`, `Reports.tsx`, `FinFaturamentoWallboard.tsx`, `finFaturamentoRelatorio.ts`, `finFaturamentoRelatorio.test.ts`, `diretrizes.ts`): 1. Implementado ModoMatrizFaturamento ("cadastro" vs "sequencial") no Wallboard de Faturamento GW Jacobina; 2. No módulo Financeiro (`FinFaturamentoGwjaco.tsx`), a matriz exibe as colunas estritamente baseadas no cadastro das torres físicas (`torre_numero`), mapeando 1-a-1 cada tramo registrado; 3. Na visão Geral (`Reports.tsx`), mantém-se o avanço sequencial por torres completas (expedidos e faturados da esquerda para a direita); 4. Adicionado seletor visual no cabeçalho da matriz permitindo alternar sob demanda entre "Por Torres (Cadastro)" e "Torres Completas"; 5. Testes unitários atualizados com 100% de aprovação.',
  },
  {
    data: '2026-09-22',
    resumo: 'Geral > Relatórios — Substituição dos Relatórios pelo Painel de Faturamento GW Jacobina com Acesso Liberado (`Reports.tsx`, `App.tsx`, `diretrizes.ts`): 1. Substituição dos relatórios antigos (Catálogo SAP, Fluxo de Solicitações e Desempenho do Helpdesk) pelo relatório consolidado de Faturamento GW Jacobina (Wallboard), exibindo a matriz sequencial de avanço por torre e tramo, KPIs em tempo real e gráfico de ritmo mensal/semanal; 2. Acesso liberado universalmente na rota `/relatorios` para todos os perfis autenticados, permitindo visualização direta a partir do menu Geral e suporte à edição de tramos.',
  },
  {
    data: '2026-09-22',
    resumo: 'Financeiro > Faturamento GW Jacobina — Correção da Escala do Gráfico Mensal e Preenchimento Sequencial de Torres (`FinFaturamentoWallboard.tsx`, `finFaturamentoRelatorio.ts`, `finFaturamentoRelatorio.test.ts`, `diretrizes.ts`): 1. Correção de escala visual no gráfico de ritmo de tramos faturados por mês e semana: eliminação de conflito de flexbox (`justify-end` somado a `height: %` e textos `shrink-0`) que causava achatamento idêntico nas barras de valores diferentes (14 e 12 com a mesma altura em pixels); agora o track isolado com altura percentual matemática posiciona o 12 a 85,7% da altura do 14 e o rótulo numérico logo acima do topo da barra; 2. Preenchimento sequencial de torres: os tramos não ficam mais atrelados à chave estática torre-tramo do cadastro inicial, sendo agrupados por tipo (T1 a T5), ordenados priorizando expedidos primeiro, faturados em seguida e pendentes por último, completando as torres da esquerda para a direita; 3. Atualização da contagem de torres completas em `resumoFaturamento`: cada torre necessita dos 5 tramos preenchidos (expedidos ou faturados), elevando o indicador de 1/23 para 4/23 torres completas (com 4 em andamento e 15 não iniciadas); 4. Interatividade aprimorada no Wallboard: cliques nas células, na régua e no KPI de torres completas refletem exatamente os tramos atribuídos à coluna visual; 5. Testes unitários atualizados e 100% aprovados.',
  },
  {
    data: '2026-09-22',
    resumo: 'RH > Colaboradores — Vínculo CLT/PJ, Rótulo Dinâmico CPF/Matrícula e Padronização de Turnos (`RhColaboradores.tsx`, `rhApi.ts`, `rhCadastrosAcesso.test.ts`, `types.ts`, `database.types.ts`, migration `20260922110000_rh_pessoas_tipo_vinculo.sql`, `diretrizes.ts`): 1. Adicionado campo de regime de contratação (CLT ou PJ) no cadastro e edição de colaboradores (`rh_pessoas`), com todos os registros pré-existentes definidos como "CLT"; 2. Alternância dinâmica de rótulo e placeholder: colaboradores CLT exibem "Matrícula *" e prestadores PJ exibem "CPF *", com validação e mensagens de duplicidade contextualizadas; 3. Exibição de badges com o vínculo (CLT em cinza neutro e PJ em âmbar) ao lado do identificador na listagem, e novo filtro rápido por regime (Todos/CLT/PJ); 4. Padronização completa de turnos para MAIÚSCULO ("1º TURNO", "2º TURNO", etc.) tanto na tabela `rh_pessoas` quanto em `rh_turnos`, eliminando duplicidades ("1º Turno" vs "1º TURNO") nas opções de filtro; 5. Testes unitários atualizados e aprovados com 100% de sucesso.',
  },
  {
    data: '2026-09-22',
    resumo: 'RH > Cadastros — Liberação de Permissão RLS para Gravação de Colaboradores, Setores, Turnos e %HE (`rh_cadastros_rls_write.sql`, `rhApi.ts`, `rhCadastrosAcesso.test.ts`, `diretrizes.ts`): 1. Correção do bloqueio de salvamento no Supabase (erro "new row violates row-level security policy for table rh_pessoas"): colaboradores pertencentes ao setor de RH (sector_id = "1") ou com permissão de acesso ao módulo agora possuem autorização de escrita direta para cadastrar, editar e inativar colaboradores, setores, turnos e percentual de hora extra; 2. Criada função de segurança SECURITY DEFINER `pode_gerir_rh(p_page_id text)` e atualizadas as políticas RLS de escrita de `rh_pessoas`, `rh_setores`, `rh_turnos` e `rh_hora_extra` no PostgreSQL; 3. Mapeamento defensivo de violação de RLS (código 42501) em `rhApi.ts` para mensagens amigáveis em português na interface; 4. Suíte de testes unitários criada em `rhCadastrosAcesso.test.ts` e aprovada com 100% de sucesso.',
  },
  {
    data: '2026-09-21',
    resumo: 'SSMA > EPI por Função — Exportação em PDF Paisagem da Matriz Oficial TEN (`exportMatrizEpiFuncaoPdf.ts`, `exportMatrizEpiFuncaoPdf.test.ts`, `SsmaEpiPorFuncaoView.tsx`, `diretrizes.ts`): 1. Implementação da exportação em PDF em formato Paisagem (A4) reproduzindo com fidelidade absoluta a matriz de especificações de EPIs da fábrica TEN (54 funções, 31 EPIs, cabeçalho corporativo com logo TEN e título, célula com divisão diagonal, coluna C.A DO EPI e colunas de funções com texto rotacionado a 90°); 2. Mapeamento dinâmico e vetorial das cores de preenchimento oficiais (Amarelo #FFC000 para EPI básico obrigatório, Laranja/Ferrugem #E14D1F para específico obrigatório e tarja condicional em vermelho para o abafador concha); 3. Legenda oficial no rodapé da tabela com setas vetoriais e linha inferior de N° DE FUNCIONÁRIOS com headcounts rotacionados; 4. Botão "Exportar PDF" integrado com feedback de loading no cabeçalho de ações da tela; 5. Testes unitários com 100% de aprovação e build de produção validado.',
  },
  {
    data: '2026-09-21',
    resumo: 'SSMA > EPI por Função — Reformulação Completa do Cadastro Master-Detail e Matriz Geral (`SsmaEpiPorFuncaoView.tsx`, `ssmaEpiPorFuncaoApi.ts`, `ssmaEpiPorFuncaoApi.test.ts`, `SsmaHub.tsx`, `diretrizes.ts`): 1. Diagnóstico e resolução do gargalo de consulta individual por função: agora os 300 requisitos de EPI e 54 funções são carregados unificados em lote com seus relacionamentos, garantindo navegação instantânea a 0ms e busca em tempo real em toda a matriz; 2. Implementação de visualização dupla: Modo Master-Detail com split screen (painel esquerdo com cargos, busca e badges de contagem/pendência; painel direito com requisitos organizados em Básico Obrigatório, Específico e Condicional por Exposição com fotos do Book) e Modo Matriz Geral (tabela unificada para busca global e auditoria); 3. Inclusão de CRUD completo de Funções/Cargos (`salvarFuncaoEpi` com numeração sequencial automática `FUN-XXX`) e exclusão/desvinculação de EPIs; 4. Seletor enriquecido no modal de vínculo com o Book de EPIs com busca textual, código SAP, CA, fabricante e miniatura de foto; 5. KPIs no topo com total de funções, requisitos mapeados, vinculados ao Book e alerta de pendências; 6. Cobertura de testes unitários aprovada e build de produção validado sem regressões.',
  },
  {
    data: '2026-09-21',
    resumo: 'Suprimentos > Análise de Cotações — Correção de Chave Estrangeira ao Salvar Proposta e Isolamento de Itens (`cotacoes.ts`, `cotacoesApi.ts`, `AnaliseCotacoes.tsx`, `cotacoesSalvamento.test.ts`, `diretrizes.ts`): 1. Diagnóstico e resolução do erro de violação de chave estrangeira ("cotacao_propostas_processo_id_fkey") originado pela tentativa de persistir propostas vinculadas a processos excluídos, recriados ou dessincronizados na aba do navegador; 2. Em `salvarProcessoCotacao` (`cotacoesApi.ts`), adicionada validação de UUID e checagem preventiva no Supabase para garantir a existência do processo antes da execução da RPC, orientando o comprador com mensagem clara se o processo tiver sido removido; 3. Mapeamento defensivo do erro PostgreSQL 23503 para mensagens amigáveis na interface em vez de exibir exceção bruta de banco de dados; 4. Em `propostaParaDraft` (`cotacoes.ts`), garantia de isolamento entre processos: cópia/importação de propostas entre processos distintos agora reseta `processo_item_id`, impedindo o reaproveitamento de chaves órfãs de itens do processo de origem e acionando o reconciliador automático; 5. Em `AnaliseCotacoes.tsx`, sincronização da URL ativa com `processoId`, recuperação graciosa redirecionando para a listagem em caso de processo inexistente, e expurgo de rascunhos no `localStorage` na exclusão; 6. Cobertura de testes unitários adicionada e 100% aprovada no Vitest.',
  },
  {
    data: '2026-09-21',
    resumo: 'Almoxarifado > Abrir RM — Liberação de Permissão RLS para Gravação de RM no Supabase (`AbrirRm.tsx`, `localDb.ts`, `abrirRmVinculo.test.ts`, `20260921104500_almox_abrir_rm_core_solicitacoes_rls.sql`, `diretrizes.ts`): 1. Correção do bloqueio de sincronização com o banco remoto na vinculação de número de RM da solicitação: usuários com acesso concedido à página "Abrir RM" (via `page_access->>\'almox_abrir_rm\' = \'true\'` ou setor Almoxarifado, como o perfil de Ayron) estavam sendo barrados pela política RLS de UPDATE em `core_solicitacoes`, fazendo com que o número da RM ficasse salvo apenas no cache local do navegador; 2. Nova função `pode_abrir_rm()` criada no Postgres e integrada às políticas `requests_update` e `requests_read` em `core_solicitacoes`, autorizando a gravação definitiva da coluna `linked_rm_number` para qualquer colaborador que possua acesso ao módulo; 3. Implementado fallback de update direto em `localDb.updateLinkedRM` e reversão atômica do cache local em caso de erro na rede; 4. Cobertura completa de testes unitários adicionada e validada.',
  },
  {
    data: '2026-09-21',
    resumo: 'Suprimentos > Central de Compras e Análise de Cotações — Coluna com Número da Cotação, Abertura do Mapa Comparativo em Nova Janela e Transição Automática de Status (`Compras.tsx`, `AnaliseCotacoes.tsx`, `cotacoesApi.ts`, `localDb.ts`, `diretrizes.ts`): 1. Na Central de Compras (`Compras.tsx`), inclusão de coluna "Cotação" na tabela da listagem e nos cards móveis, exibindo o identificador oficial do processo de cotação aberto (ex.: "COT-210926-01"); 2. O número da cotação possui link direto com abertura em nova janela/aba (`target="_blank"` com rota `/suprimentos/analise-cotacoes?processoId=...&fase=mapa`), levando o comprador imediatamente ao Mapa Comparativo completo sem perder o contexto, paginação ou filtros da Central de Compras; 3. Criação de processos de cotação em lote agora promove automaticamente o status de todas as requisições vinculadas para "Análise de Cotações", sincronizando localmente no `localDb` e em lote no Supabase com histórico de auditoria (`sap_me5a_rc` e `sap_requisicoes_observacoes`); 4. Limpeza automática do cache em memória da Central de Compras (`limparComprasMemoryCache`) para atualização instantânea dos indicadores e listagens.',
  },
  {
    data: '2026-09-18',
    resumo: 'Suprimentos > Recorrência de Compras — Foco Exclusivo em Itens com Compras Repetidas (`TabRecorrenciaCompras.tsx`, `historicoAnalytics.ts`, `historicoAnalytics.test.ts`, `diretrizes.ts`): 1. Na análise de recorrência de compras (`TabRecorrenciaCompras.tsx`), implementado filtro padrão ativado para observar exclusivamente itens que se repetem (2 ou mais compras distintas), ocultando itens de compra única pontual que poluíam o ranking de Pareto e as tabelas; 2. Em `calcRecorrencia` (`historicoAnalytics.ts`), adicionado o parâmetro `apenasRecorrentes` (filtrando itens com menos de 2 compras distintas); 3. Em `detectarAlertasAuditoria` (`historicoAnalytics.ts`), o alerta de "Maior valor total comprado" passa a considerar estritamente itens que possuem histórico de repetição (2+ pedidos), evitando falsos positivos de compras pontuais isoladas; 4. Adicionado seletor de modo na barra de filtros ("Recorrentes (2+)" ativo por padrão vs "Todas as compras"); 5. Atualizados os KPIs para refletir o Valor Total Recorrente e total de itens recorrentes em análise; 6. Testes unitários adicionados com 100% de aprovação no Vitest.',
  },
  {
    data: '2026-09-18',
    resumo: 'Suprimentos > Otimização da Central de Compras e Filtro de Contratos na Gestão de Suprimentos (`Compras.tsx`, `SapDashboards.tsx`, `FiltrosSuprimentos.tsx`, `filtrosSuprimentosContrato.test.ts`, `diretrizes.ts`): 1. Na Central de Compras (`Compras.tsx`), implementado cache em memória de sessão (`comprasMemoryCache`) eliminando o bloqueio de carregamento nas transições de página (abertura instantânea a 0ms); 2. Paralelização completa de consultas ao Supabase via `Promise.all` (catálogo ZL0169, histórico de cotações, mapa de processos e pedidos ZL0132 em lotes simultâneos), reduzindo o tempo de carregamento da rede em mais de 80%; 3. Fast-path de renderização imediata com dados do `localDb` e salvamento de observações/status em tempo real sem refetch da base externa; 4. Nos Dashboards de Gestão de Suprimentos (`SapDashboards.tsx` / `FiltrosSuprimentos.tsx`), adicionado novo filtro global "Contrato" com as opções "Sem contratos" (default), "Com contratos" e "Todos (com e sem contrato)", integrado à função canônica `ehItemDeContrato` (`contratoPedido.ts`); 5. Cobertura de testes unitários adicionada e 100% validada.',
  },
  {
    data: '2026-09-18',
    resumo: 'Suprimentos > Central de Compras — Coluna de Cotação e Janela Suspensa do Mapa Comparativo (`Compras.tsx`, `cotacoesApi.ts`, `cotacoes.ts`, `MapaCotacaoModal.tsx`, `MapaComparativo.tsx`, `AnaliseCotacoes.tsx`, `diretrizes.ts`): 1. Adicionada nova coluna "Cotação" na tabela plana da Central de Compras e badge correspondente nos cards, identificando de imediato os itens vinculados a processos de cotação (ex: "COT-180926-26"); 2. Abertura do Mapa Comparativo de Cotação em janela suspensa (modal flutuante responsivo) com 1 clique diretamente no número da cotação, permitindo visualizar propostas recebidas, rodadas de negociação, comparativo de custos e exportações sem sair da Central de Compras; 3. Suporte a atalho dentro da janela suspensa para abrir o processo em tela cheia no módulo de Análise de Cotações; 4. Indexação dinâmica de itens cotados por RI e RM/Item no banco Supabase (`sup_cotacao_processos` e `sup_cotacao_processo_itens`); 5. Integração da cotação na busca global de texto da Central de Compras e na exportação completa para planilha Excel (.xlsx); 6. Itens sem processo vinculado exibem traço neutro ("—") mantendo a clareza visual.',
  },
  {
    data: '2026-09-18',
    resumo: 'Financeiro > Faturamento GW Jacobina — Padronização de Rótulos em Últimas Notas e Inversão Física da Matriz de Torres (`FinFaturamentoWallboard.tsx`, `finFaturamentoRelatorio.ts`, `finFaturamentoRelatorio.test.ts`, `diretrizes.ts`): 1. No card "Últimas notas emitidas" do Wallboard, padronizada a identificação do tramo para o formato oficial "Torre [número] - Tramo" (ex.: "Torre 9 - T1", "Torre 12 - T3"), substituindo o formato resumido anterior; 2. No painel "Avanço por torre e tramo", invertida a ordem vertical das linhas de tramos para T5 no topo e T1 na base (T5 -> T1), alinhando a matriz do Wallboard à montagem física real das torres eólicas da fábrica TEN; 3. Cobertura completa de testes unitários atualizada e validada.',
  },
  {
    data: '2026-09-18',
    resumo: 'Almoxarifado > Movimentações de Estoque — Exibição da Data da Última Importação SAP MB51 e Frescor da Base (`Movimentacoes.tsx`, `localDb.ts`, `diretrizes.ts`): 1. Inclusão no cabeçalho do módulo da data e horário exatos da última importação da transação SAP MB51, com nome do arquivo de planilha e tooltip com o nome do usuário responsável; 2. Badge visual informando a data limite dos dados de movimentação presentes na base ("Base com dados até DD/MM/AAAA"); 3. Novos métodos `getLatestImportLog` e `fetchLatestImportLog` no `localDb` para consulta leve e reativa do histórico de importações do Supabase; 4. Atualização automática imediata do cabeçalho ao realizar novo upload ou clicar em Atualizar.',
  },
  {
    data: '2026-09-18',
    resumo: 'Permissões de Formulários para Visualizadores & Seleção Granular no Painel Administrativo (`pages.ts`, `pages.test.ts`, `PageAccessModal.tsx`, `UsersByModuleView.tsx`, `BulkPageAccessModal.tsx`, `App.tsx`, `SsmaHub.tsx`, `PortariaHub.tsx`, `LogisticaExpedicao.tsx`, `diretrizes.ts`): 1. Regra de Formulários para Perfil Visualizador: o único formulário operacional liberado universalmente por padrão para todos os visualizadores é o RID (FRM.SSMA-0001); formulários específicos do setor do colaborador (ex.: Almoxarifado para membros do Almoxarifado, Portaria para membros da Portaria/Vigilância) são liberados por padrão; formulários de outros setores permanecem bloqueados para visualizadores; 2. O administrador possui autonomia total para conceder ou revogar qualquer formulário individual por usuário (override manual); 3. Admin > Módulos de Acesso (Visão Colaborador): interface expansível por grupo com checkboxes para cada um dos 13 formulários detalhados, badges de contexto informando o motivo da liberação/bloqueio ("Universal (RID)", "Padrão - seu setor", "Bloqueado p/ visualizador", "Liberado manual", etc.), botões de restauração rápida e ações em lote no cabeçalho do grupo; 4. Admin > Módulos de Acesso (Visão por Módulo): adicionado seletor de formulários específicos na barra de filtros, tabela de usuários com status contextual e ações de liberação/bloqueio pontual com 1 clique; 5. Suporte completo na Edição em Lote (`BulkPageAccessModal.tsx`); 6. Roteamento e Hubs protegidos: URLs diretas em `/formularios/*` e grids de cards em `SsmaHub`, `PortariaHub` e `LogisticaExpedicao` verificam `canAccessForm` dinamicamente; 7. Testes unitários com 100% de aprovação (42 testes cobrindo todas as matrizes de acesso).',
  },
  {
    data: '2026-09-18',
    resumo: 'Catálogo SAP & Nova Solicitação de Compras — Exclusão de Códigos Inativos, Coluna Única de Status e Janela de Alerta para Ativação com o Setor Fiscal (`buscar_materiais_catalogo`, `buscar_materiais`, `materiais.ts`, `materiais.test.ts`, `Materials.tsx`, `MaterialSearchModal.tsx`, `NewRequest.tsx`, `diretrizes.ts`): 1. Expurgados da exibição e busca todos os códigos de materiais SAP inativos (iniciados com 9 ou com letras), tanto a nível de banco de dados (RPCs `buscar_materiais_catalogo` e `buscar_materiais`) quanto no cliente via `ehCodigoSapInativo()`; 2. Unificada a coluna como "Status" nas tabelas do Catálogo SAP (`Materials.tsx`) e do modal de busca de compras (`MaterialSearchModal.tsx`), removendo duplicidades; 3. Implementada janela modal de alerta (`ConfirmDialog`) caso o usuário tente selecionar ou solicitar um item com status obsoleto no SAP (Z1/Obsoleto), instruindo explicitamente sobre a necessidade de solicitar a ativação com o setor Fiscal; 4. Interceptação no envio do formulário de Nova Solicitação de Compra exibindo modal de alerta caso haja materiais obsoletos na lista; 5. Exibição de banner de alerta nos itens selecionados no formulário de Nova Solicitação de Compra orientando acionar o setor Fiscal; 6. Suporte da coluna Status na exportação de planilha CSV do Catálogo SAP; 7. Testes unitários com 100% de aprovação.',
  },
  {
    data: '2026-09-17',
    resumo: 'Almoxarifado > Movimentações — Vínculo de Saídas de Estoque com Elemento PEP (`vw_mb51_classificado`, `fin_pep`, `types.ts`, `SaidasPepPanel.tsx`, `Movimentacoes.tsx`, `diretrizes.ts`): 1. Vinculada a view de movimentações de estoque `vw_mb51_classificado` à tabela `fin_pep` pelo código WBS (`btrim(m.elemento_pep) = p.wbs_element`), expondo nome da PEP (`pep_nome`), projeto (`pep_projeto`) e nível (`pep_nivel`); 2. Adicionada nova aba "Saídas por PEP" em Almoxarifado > Movimentações para análise detalhada do consumo de estoque por frente de serviço / elemento PEP; 3. Painel analítico com KPIs de total de saídas, % apropriado a PEPs cadastrados, quantidade de PEPs atendidos e maior PEP em consumo; 4. Gráfico horizontal de barras Top 10 PEPs mais consumidos com seleção interativa; 5. Tabela analítica agregada com busca por código/nome de PEP e código/descrição de material, filtros por projeto e alocação; 6. Drill-down expansível por linha exibindo detalhe de cada material consumido no PEP (código, descrição, quantidade e valor); 7. Exportação profissional para Excel (.xlsx) com duas abas: Resumo Consolidado por PEP e Extrato Detalhado de Saídas; 8. Enriquecida a tabela da aba "Visão Geral" com a coluna Elemento PEP exibindo código e descrição com ordenação dedicada.',
  },
  {
    data: '2026-09-17',
    resumo: 'Financeiro — Tabela fin_pep e Importador de Estrutura PEP / WBS Element (`fin_pep`, `finPepApi.ts`, `finPepImportacao.ts`, `finPepImportacao.test.ts`, `ImportarPepModal.tsx`, `FinPepView.tsx`, `pages.ts`, `moduleHomes.ts`, `App.tsx`, `diretrizes.ts`): 1. Criação da tabela `fin_pep` no Supabase com índices e políticas de segurança RLS para armazenamento da Estrutura Analítica do Projeto (WBS Element) do SAP; 2. Modal de importação com suporte a upload de planilhas (.xlsx, .xls, .csv) e colagem direta de texto do Excel (Ctrl+V); 3. Parser resiliente com reconhecimento automático de colunas (Centro de lucro, Definição do projeto, WBS element, Name, Level, Unidade de medida, Moeda, Empresa, Código elemento classificação contábil, Código elemento de faturamento, Status, IFRS15 - OD); 4. Opções de gravação em lote: Upsert idempotente ou Substituição completa da base; 5. Tela de consulta e gestão `/financeiro/pep` com KPIs de total de nós, projetos e centros de lucro, barra de pesquisa global, filtros por nível e projeto, ordenação e exportação para Excel (.xlsx); 6. Testes unitários com 100% de aprovação.',
  },
  {
    data: '2026-09-17',
    resumo: 'Contratos (ME3N) — Coluna Tipo com opções PJ, Serviço e Material (`TabContratosLista.tsx`, `ContratoDetailModal.tsx`, `contratos.ts`, `localDb.ts`, `types.ts`, `database.types.ts`, `diretrizes.ts`): 1. Adicionada a coluna Tipo com badges interativos para seleção rápida direto na linha da tabela de contratos com stopPropagation; 2. Opções suportadas: PJ, Serviço e Material; 3. Persistência imediata no banco via `contratos_detalhes.tipo` e preservação na importação ME3N; 4. Filtro por tipo na barra de pesquisa, busca global e exportação para Excel.',
  },
  {
    data: '2026-09-17',
    resumo: 'Logística & Expedição — Histórico de Observações, Justificativas de SLA e Evidências com Fotos nas Carretas (`expedicao_tramos`, `expedicaoApi.ts`, `expedicaoRelatorio.ts`, `expedicaoRelatorio.test.ts`, `ExpedicaoRelatorioLeadTime.tsx`, `TramoCard.tsx`, `LogisticaExpedicao.tsx`, `types.ts`, `diretrizes.ts`): 1. Adicionada capacidade de registrar histórico completo e auditável de observações, justificativas de permanência (> 24h) e ocorrências operacionais por carreta; 2. Anexo de evidências fotográficas e documentais com compressão obrigatória no navegador via `comprimirImagemUpload` (Regra 1 do AGENTS.md), garantindo upload ágil e economia de egress/storage; 3. Visualização em linha do tempo com autor, data/hora legível, tag da classificação (Justificativa SLA, Ocorrência, Geral), texto e galeria de fotos; 4. Modal lightbox integrado para inspeção de imagens em tela cheia com opção de download do arquivo original; 5. Badges informativos de contagem de observações e anexos na tabela do relatório analítico de lead time e no cabeçalho do tramo na tela operacional; 6. Exportação para Excel (.xlsx) contendo observações consolidadas e contagem de evidências; 7. Cobertura de testes unitários com 100% de aprovação.',
  },
  {
    data: '2026-09-17',
    resumo: 'Logística & Expedição — Relatório e Gráficos de Lead Time das Carretas (`expedicaoRelatorio.ts`, `expedicaoRelatorio.test.ts`, `ExpedicaoRelatorioLeadTime.tsx`, `expedicaoApi.ts`, `LogisticaExpedicao.tsx`, `App.tsx`, `Formularios.tsx`, `diretrizes.ts`): 1. Implementado painel analítico completo para monitoramento dos lead times operacionais de carretas na planta TEN; 2. Visão Semanal: gráficos de evolução temporal do lead time médio (horas), volume total de carretas, identificação de veículos que ultrapassaram o SLA de 24 horas e decomposição dos gargalos por etapa (espera Portaria ➔ Pátio vs operação Pátio ➔ Expedição); 3. Visão por Carreta: ranking e gráfico horizontal de barras com linha de corte visual em 24h e destaque por cores conforme o status de SLA (verde <= 24h, âmbar 18h-24h, vermelho > 24h); 4. Visão por Transportadora: comparativo de lead time médio e taxa de violação de SLA por empresa; 5. Filtro rápido de 1 clique "Apenas carretas > 24h", pesquisa textual, presets de data e exportação consolidada em planilha Excel (.xlsx); 6. Roteamento integrado em `/formularios/logistica-expedicao/relatorio` e botão de acesso direto na listagem de carregamentos; 7. Testes unitários com 100% de aprovação (14 testes cobrindo todas as regras de tempo e SLA).',
  },
  {
    data: '2026-09-17',
    resumo: 'Suprimentos > Central de Compras / Sem MIGO — Modelo Padronizado do E-mail de Coleta (`coletaEmail.ts`, `coletaEmail.test.ts`, `diretrizes.ts`): 1. Atualizado o formato do corpo do e-mail da lista de coleta com saudação "Bom dia!", resumo de quantidade de itens e valor total seguido de separador de cabeçalho; 2. Agrupamento estruturado em dois níveis: cabeçalho por FORNECEDOR e sub-blocos por número de Pedido de Compra (PO); 3. Formatação objetiva dos itens com Código, Material, Quantidade e Valor, com divisórias por fornecedor; 4. Testes unitários atualizados com 100% de aprovação (10 testes cobrindo saudação, agrupamento de múltiplos POs, ordenação e modelo exato).',
  },
  {
    data: '2026-09-16',
    resumo: 'Logística & Expedição e Matriz de Autonomia — Campo de Pesquisa em Expedição e Correção de Números de Tramos por Torre (`LogisticaExpedicao.tsx`, `expedicaoApi.ts`, `projetosKitsAutonomia.ts`, `projetosKitsAutonomia.test.ts`, `types.ts`, `diretrizes.ts`): 1. Adicionado campo de pesquisa instantânea na listagem do Formulário de Logística e Expedição com suporte a busca por número do tramo (ex: 3192), protocolo (EXP-...), transportadora, motorista, placas e nota fiscal, com contador de resultados e botão para limpar filtro; 2. Na listagem de carregamentos, os números de tramo agora são destacados em badges visíveis e incorporados ao rótulo dos tramos; 3. Correção na Matriz de Autonomia de Kits: eliminada a propagação indevida de números de série físicos sintéticos oriundos da fórmula teórica de `proj_tramos_gwjaco`, que fazia com que torres superiores (ex: Torre 10, Torre 8, Torre 6) herdassem números baixos duplicados (como 3192, 3182, 3169) e virassem indevidamente status preto (Saída Portaria); agora as séries vêm estritamente das alocações reais registradas na fábrica e no almoxarifado.',
  },
  {
    data: '2026-09-16',
    resumo: 'Almoxarifado > Projetos — Matriz de Autonomia de Kits: Legenda no Rodapé, Status Preto para Saída da Portaria e Sincronização Automática com Formulário de Logística & Expedição (`MatrizAutonomiaKits.tsx`, `projetosKitsAutonomia.ts`, `projetosKitsAutonomia.test.ts`, `projetosApi.ts`, `useDadosProjetos.ts`, migration `20260916100000_allow_status_5_saida_portaria.sql`, `diretrizes.ts`): 1. A legenda de cores dos status operacionais foi movida do topo da tela para um painel estruturado na parte inferior da tabela matricial; 2. Implementado o novo status 5 (Saída Portaria / Preto `#09090B`), representando os tramos que já concluíram a expedição e saíram pela portaria da fábrica; 3. Sincronização automática em tempo real: o status 5 é alimentado diretamente pelos registros de tramos lançados no formulário de Logística e Expedição (`expedicao_tramos`), cruzando o número do tramo (série de 4 dígitos) com a série das células da matriz e da fábrica (`proj_tramos_gwjaco`); 4. As células sincronizadas automaticamente recebem identificação no hover e no modal de edição, garantindo total rastreabilidade; 5. O cabeçalho superior foi simplificado com controles de paginação (12 Torres / Todas) mais limpos; 6. Atualizado o modal de edição de células com suporte a gravação manual do status 5 e constraint no Supabase; 7. Testes unitários com 100% de aprovação (9 testes cobrindo todas as regras de cálculo e sincronização).',
  },
  {
    data: '2026-09-16',
    resumo: 'Autenticação & Sessão — Sessão Permanente para Usuário de TV Wallboard (`tv.fin`, `sessaoDiaria.ts`, `sessaoDiaria.test.ts`, `App.tsx`, `diretrizes.ts`): 1. Implementado suporte a sessão contínua/permanente para o usuário `tv.fin` (e identificadores ou perfis com cargo TV), impedindo o logout forçado diário à meia-noite e desconexões por inatividade; 2. Na inicialização do app (`App.tsx`), sessões ativas do usuário `tv.fin` não são descartadas por virada de dia e têm sua marcação diária renovada automaticamente; 3. Adicionado heartbeat periódico e listener de reconexão de rede (online/focus) que renova a sessão Supabase Auth e o dia local em background sem interrupção de exibição; 4. Direcionamento automático para o painel de parede Wallboard (`/financeiro/faturamento-gwjaco`) no login ou na abertura da raiz `/`; 5. Fallback tolerante a falhas na inicialização: preserva o perfil ativo em cache local caso ocorra oscilação momentânea de conexão ao consultar `core_perfis`; 6. Testes unitários cobrindo todos os cenários de sessão permanente com 100% de aprovação.',
  },
  {
    data: '2026-09-16',
    resumo: 'Suprimentos > Fretes — Renomeação de Página, Filtro Sem MIGO e Indicador de Frete por Item e Quantidade (`pages.ts`, `BahiaSulAnalyticsPanel.tsx`, `bahiasul.ts`, `bahiasul.test.ts`, `diretrizes.ts`): 1. Rótulo da página `/suprimentos/frete` atualizado no menu de navegação de "Estimador de Frete" para "Fretes"; 2. Implementado filtro rápido "Sem MIGO" no Acompanhamento de Entregas da Bahia Sul (`BahiaSulAnalyticsPanel.tsx`), ocultando entregas cujos itens já possuem registro de MIGO no SAP mesmo se a transportadora demorar para atualizar o status como entregue; 3. Coluna de Pedido SAP enriquecida com badges do status de MIGO (MIGO OK, MIGO Parcial ou Sem MIGO); 4. No modal de detalhamento do CTe, adicionado card de cálculo de indicadores de frete unitário ("Frete Médio / por Item" do PO e "Frete Unitário / por Quantidade"), além de colunas de rateio proporcional por linha e valor unitário estimado na tabela de itens do pedido; 5. Inclusão dos campos de status MIGO e indicadores de frete unitário na exportação Excel.',
  },
  {
    data: '2026-09-15',
    resumo: 'Suprimentos > Central de Compras — Seleção Múltipla de Transportadoras e Correção do Filtro de Promessa em "Sem MIGO" (`DiligenciamentoSemMigoTable.tsx`, `Compras.tsx`, `diligenciamento.ts`, `diligenciamento.test.ts`, `diretrizes.ts`): 1. Na aba "Sem MIGO" (Diligenciamento), substituído o filtro dropdown nativo de transportadora pelo componente padronizado `MultiSelectFilter`, permitindo seleção múltipla com checkboxes, busca integrada, chips de seleção ativa e opção para itens "Sem transportadora"; 2. Corrigida a divergência no filtro de Data de Promessa (`DateRangeFilter`): pedidos na visão "Sem MIGO" agora avaliam diretamente a data de previsão efetiva calculada (`item.previsaoEfetiva`, baseada na remessa do pedido + prazos de transporte por UF ou edição manual), eliminando o vazamento de itens com datas antigas da RM (`data_entrega_prevista`) cujas previsões de pedido caíam fora do período filtrado; 3. Atualizado o contador de itens localizados para refletir com exatidão a contagem visível após os filtros de diligenciamento; 4. Testes unitários com 100% de aprovação (36 testes cobrindo seleção múltipla de transportadoras, sentinelas e filtragem de promessa).',
  },
  {
    data: '2026-09-15',
    resumo: 'SSMA > Formulários RID — Opções de Resposta no Editor, Plano de Ação para Fechamento do RID, Menções de Usuários do SISTEN e Contagem de Dias em Aberto (`SsmaFormEditorModal.tsx`, `SsmaRidDetalhesModal.tsx`, `SsmaRidPlanosAcaoView.tsx`, `SsmaRidView.tsx`, `SsmaHub.tsx`, `ssmaApi.ts`, `types.ts`, migration `20260915180000_add_plano_acao_to_ssma_rid_desvios.sql`, `ssmaPlanoAcao.test.ts`, `diretrizes.ts`): 1. No editor de formulários do RID (`SsmaFormEditorModal.tsx`), adicionada a visualização e edição direta de Opções de Resposta dentro do card de cada pergunta da aba "Perguntas", com chips de opções, exclusão individual, adição rápida inline, ordenação e indicação de perguntas booleanas; 2. No modal de detalhes do RID (`SsmaRidDetalhesModal.tsx`), implementada seção interativa de Plano de Ação para Fechamento do RID, contendo seleção da área de destino da demanda, prazo limite, contagem dinâmica de dias em aberto (ou tempo até conclusão), campo de demanda com menção a usuários via `@` com busca exclusiva em usuários ativos do SISTEN (`core_perfis` e `localDb`), chips de responsáveis marcados, status do plano (Pendente, Em Andamento, Concluído), parecer de conclusão e ação direta para concluir e fechar o RID; 3. Nova janela/aba "Planos de Ação" no RID (`SsmaRidPlanosAcaoView.tsx`) apresentando cards e tabela consolidada de todas as demandas direcionadas, contagem de dias em aberto em cada ação, novo KPI de tempo médio em aberto das ações ativas, filtros por área, status e responsável marcado, atalho para abrir o RID e exportação CSV com dias em aberto; 4. Migração no Supabase adicionando coluna indexada `plano_acao jsonb` na tabela `ssma_rid_desvios` com RLS.',
  },
  {
    data: '2026-09-14',
    resumo: 'Suprimentos > Cadastros Gerais > Grupos Compradores — Classificação de Comprador Responsável por Setor Solicitante (`GestaoGrupoComprador.tsx`, `setorCompradorApi.ts`, `setorCompradorApi.test.ts`, `almoxarifadoRm.ts`, `AbrirRm.tsx`, `types.ts`, `sup_setor_compradores`, `diretrizes.ts`): 1. Substituída a regra que vinculava comprador responsável na abertura da RM por grupo de mercadorias SAP pela regra baseada no setor dono da solicitação (`solicitante_sector_id`), mapeando os 19 setores oficiais para os compradores responsáveis correspondentes (575 André, 314 Itana, 358 Isadora, 610 Giulia); 2. A tela de Gestão de Grupos Compradores foi reformulada com navegação em duas janelas: Janela Inicial "Compradores por Setor Solicitante" (ativa na abertura da RM, com edição rápida de comprador, KPIs de setores por comprador e busca textual) e Janela Secundária "Grupos de Mercadorias SAP" (mantida como consulta histórica/secundária, explicitamente sinalizada sem função na RM no momento); 3. Criação da tabela persistente `sup_setor_compradores` no Supabase com RLS e carga inicial dos 19 setores; 4. Atualização da abertura de RM (`AbrirRm.tsx` e `almoxarifadoRm.ts`) com prioridade para comprador por setor e fallback seguro; 5. Testes unitários com 100% de cobertura das resoluções por setor.',
  },
  {
    data: '2026-09-14',
    resumo: 'Suprimentos > Frete Bahia Sul / Pesquisa por Item e Ressalva de Vínculo por Pedido (`BahiaSulAnalyticsPanel.tsx`, `bahiasul.ts`, `types.ts`, `bahiasul.test.ts`): 1. Implementada pesquisa textual por código de material e texto breve dos itens do Pedido de Compra SAP (PO) vinculado no Acompanhamento de Entregas da Bahia Sul; 2. Inserido banner visual com ressalva explícita destacando que a amarração das entregas ocorre a nível de Pedido de Compra (PO) e que a pesquisa por item localiza as remessas daquele pedido, sem garantia de que todos os itens do pedido estejam na entrega específica (devido a remessas parciais ou desdobramentos de frete); 3. Coluna de Pedido SAP na tabela de entregas enriquecida com contagem de itens do pedido e badge do item correspondente à pesquisa com alerta/tooltip da ressalva; 4. Nova seção no modal de detalhes do CTe listando todos os itens do Pedido SAP com quantidades, status MIGO e banner de ressalva; 5. Inclusão dos itens do pedido na exportação Excel.',
  },
  {
    data: '2026-09-21',
    resumo: 'Financeiro > Faturamento GW Jacobina — Simplificação de Status e Identificação nas Notas (`FinFaturamentoWallboard.tsx`, `FinFaturamentoDetalhesModal.tsx`): 1. Removida a opção e legenda de "Faturado, com restrição" da matriz e do Wallboard de parede; 2. Unificação visual de todos os tramos faturados sob a cor azul (`var(--series-1)`) e rótulo único "Faturado"; 3. Ajustado o modal de detalhes para exibir o badge consistente "Faturado"; 4. Adicionado o número sequencial do tramo na listagem de "Últimas notas emitidas" (ex: "Torre 9 - T4 - 3158").',
  },
  {
    data: '2026-09-14',
    resumo: 'Suprimentos > Central de Compras — Correção do Fallback ME2L por Material (`vw_sap_requisicoes_enriquecidas`, migration `20260914150000_fix_me2l_fallback_material_match.sql`, `diretrizes.ts`): 1. Corrigida falha de associação na view `vw_sap_requisicoes_enriquecidas` onde requisições com múltiplos itens (como a RM 1100334325) tinham todos os seus itens em aberto marcados indevidamente como "Processado" / com pedido se qualquer item daquela RM possuísse pedido no relatório ME2L; 2. O CTE `me2l_por_reqc` e o JOIN correspondente passam a casar estritamente por `(requisicao_compra, material)`, garantindo que itens com materiais distintos não herdem o pedido uns dos outros; 3. Para RMs de serviço (prefixo 17), onde não há código de material, o casamento continua preservado por requisição; 4. Eliminação de 126 falsos positivos de pedidos gerados em itens abertos em toda a base de Suprimentos.',
  },
  {
    data: '2026-09-14',
    resumo: 'Facilities > Cadastro de Rotas — Exportação para Planilha Excel (`FacilitiesRotas.tsx`, `facilitiesRotasExport.ts`, `facilitiesRotasExport.test.ts`, `diretrizes.ts`): 1. Adicionado botão "Exportar Excel" no cabeçalho principal de Cadastro de Rotas (/facilities/rotas), permitindo exportar a listagem completa ou respeitar os filtros ativos de busca, rota, ponto de embarque e status; 2. Adicionada ação dedicada de "Exportar selecionados" na barra de ações em lote para exportação pontual dos colaboradores marcados; 3. Planilha formatada com largura de colunas otimizada (Colaborador, Rota, Ponto de Embarque, Horário, Contato, Status e Data de Cadastro); 4. Cobertura de testes unitários para formatação e estruturação do workbook.',
  },
  {
    data: '2026-09-14',
    resumo: 'SSMA > Termo de Execução de Teste de Alcoolemia e Orientações (`SsmaAlcoolemiaView.tsx`, `exportSsmaAlcoolemiaPdf.ts`, `SsmaHub.tsx`, `App.tsx`, `Formularios.tsx`, migration `20260914140000_add_ssma_termo_alcoolemia_fields.sql`): 1. Implementado o formulário oficial FRM.SOC-0042 (Termo de Execução de Teste de Alcoolemia e Orientação Preventiva sobre Uso de Substâncias Psicoativas) no Módulo de SSMA; 2. Integração bidirecional com a Portaria: a lista diária carrega automaticamente os sorteados registrados pela portaria para aferição pelo SSMA; 3. Cadastro avulso de colaboradores e prestadores para testes não sorteados (Motivado por suspeita ou Pós-Acidente); 4. Modal do termo com autorização, seleção da razão do teste, registro do resultado (Negativo 0,00 mg/L, Positivo ou Recusa), local e examinador; 5. Em caso de resultado POSITIVO, exibição de alerta em destaque com emissão obrigatória do Termo Físico para assinatura imediata do colaborador; 6. Gerador de PDF oficial idêntico ao modelo impresso padrão TEN com as 6 orientações obrigatórias sobre substâncias psicoativas e campos de assinatura.',
  },
  {
    data: '2026-09-14',
    resumo: 'Portaria > Teste de Alcoolemia (`PortariaAlcoolemia.tsx`, `portariaApi.ts`, `exportPortariaPdf.ts`, `PortariaHub.tsx`, `App.tsx`, migration `20260914120000_create_port_alcoolemia_testes.sql`): 1. Implementado novo formulário oficial FRM.SGP-0015 (Teste de Alcoolemia) no módulo de Portaria; 2. Sorteio diário de colaboradores e prestadores de serviço com pesquisa integrada ao banco de RH Pessoas (`rh_pessoas`) e opção de digitação direta para terceiros / PJs; 3. Criação dinâmica do Livro Diário de Sorteados com geração sequencial de código `ALC-DDMMYY-INDICE` (Regra 2 do AGENTS.md); 4. Registro de horário, turno, código do etilômetro, vigilante operador, resultado (Negativo/Apto, Positivo, Recusa, Pendente), valor medido (mg/L), testemunha e observações; 5. Navegação diária por calendário com atalhos de Ontem/Hoje/Amanhã, filtros por turno e resultado, KPIs operacionais em tempo real e exportação do Livro Diário em PDF oficial com campo para assinaturas.',
  },
  {
    data: '2026-09-14',
    resumo: 'Financeiro > Faturamento GW Jacobina — Detalhes Interativos nos Gráficos (`FinFaturamentoWallboard.tsx`, `FinFaturamentoDetalhesModal.tsx`, `FinFaturamentoGwjaco.tsx`): 1. Implementada abertura de janela modal detalhada ao clicar em qualquer gráfico ou indicador visual do painel de parede (Wallboard); 2. Suporte a cliques no Gráfico de Ritmo (por mês e por semana), Gráfico por Tramo (T1 a T5), Matriz Torre × Tramo (células individuais e cabeçalho de torres), Lista de últimas notas e Cards de KPIs superiores; 3. Modal responsivo com mini-KPIs do recorte, abas de filtro por status (Todos, Faturados, Expedidos, Pendentes, Com Restrição), busca textual e botão de atalho para edição direta do lançamento.',
  },
  {
    data: '2026-09-12',
    resumo: 'Almoxarifado > Projetos > Visão Geral (`PainelVisaoGeral.tsx`, `PainelPosicao.tsx`): 1. A Matriz de Autonomia de Kits por Tramo (`MatrizAutonomiaKits.tsx`) foi levada para a Visão Geral (`/almoxarifado/projetos`), substituindo integralmente a antiga matriz de progresso; 2. O painel principal do módulo agora exibe a matriz operacional completa vinculada ao saldo real do almoxarifado e à composição da BOM por sub-kits (Fixadores, Plataforma, Escada | Avanti, Escada Acesso), com as cores oficiais de status 0 a 4, planejamento de semanas (W36, W37...) e modal de inspeção de componentes e itens gargalo; 3. A aba Posição & Autonomia passa a priorizar o Resumo Consolidado por Tramo (T1 a T5) e a gestão de inventário por peça.',
  },
  {
    data: '2026-09-12',
    resumo: 'Produção > Controle de Entrega — Gestão Visual em Cilindros de Torres, Tempo de Espera (Aging) e Painel de Decisão (`TorresEntregaVisual.tsx`, `ModalDetalheTramoEntrega.tsx`, `producaoEntrega.ts`, `producaoEntrega.test.ts`, `producaoApi.ts`, `ProducaoOperacao.tsx`, migration `20260912230000_create_prod_tramos_entrega.sql`): 1. Reformulação completa da visão de Controle de Entrega (`/producao/entrega`), inspirada na identidade visual física da fábrica (TEN Nordeste) com representação tridimensional das torres em cilindros segmentados (T5 Topo a T1 Base); 2. Mapeamento cromático oficial por processo: Expedido (Preto), Pátio (Verde), White (Amarelo - Montagem/Jato/Pintura), Internos (Laranja - última fase antes de acabamento superficial), Saw02 (Lilás - Marco Porta e SAW02), Saw03 (Azul) e Nav01 (Pêssego); 3. Monitoramento em tempo real do status de espera ("o que está aguardando") e tempo de permanência contínuo (aging em dias) com badges de criticidade visual (Normal, Alerta e Crítico > 4 dias); 4. Painel de Decisão Executivo com identificação de Quick Wins de conjunto ("Torres Quase Prontas 4/5" — prioridade focal da fábrica para despacho ao parque) e ranking ordenado de gargalos por posto; 5. Modal de gestão operacional ao clicar em qualquer tramo para editar etapa, tempo de espera e pendência com diagnóstico de impacto no conjunto da torre; 6. Legenda completa da fábrica com contadores dinâmicos por categoria e nota explicativa de Internos.',
  },
  {
    data: '2026-09-12',
    resumo: 'Almoxarifado > Projetos — Matriz de Autonomia de Kits por Tramo (`MatrizAutonomiaKits.tsx`, `ModalComposicaoBomKit.tsx`, `projetosKitsAutonomia.ts`, `projetosKitsAutonomia.test.ts`, `projetosApi.ts`, `useDadosProjetos.ts`, `PainelPosicao.tsx`, migration `20260912220000_create_proj_matriz_autonomia.sql`): 1. Implementada a visualização matricial dos kits por tramo para as torres idêntica à planilha operacional da fábrica, conectando o estoque físico real à BOM de engenharia; 2. Linhas agrupadas por Tramo (T5 a T1) e sub-kits internos (Fixadores, Plataforma, Escada | Avanti, Escada Acesso em T1) com as 4 cores de status padronizadas: 0 (Não atende / Vermelho), 1 (Estoque / Verde), 3 (OK Pátio / Azul - kits pagos da pré-montagem para a produção) e 4 (Expedido / Laranja - com número de série gravado); 3. Modal de inspeção da Composição do Kit na BOM ao clicar em qualquer linha ou célula, exibindo peças, consumo unitário, saldo no almoxarifado, cobertura e destaque de itens gargalo com exportação XLSX; 4. Persistência de planejamento de semanas por torre (W36, W37...) e edição rápida de células em `proj_matriz_autonomia_kits` e `proj_torres_planejamento`; 5. Alternância fluida no painel Posição & Autonomia entre a Matriz Operacional e o Resumo por Tramo.',
  },
  {
    data: '2026-09-12',
    resumo: 'Módulo Produção — Liberação de Qualidade da Fabricação de Torres, Blocos 1-2 (`pages.ts`, `moduleHomes.ts`, `Sidebar.tsx`, `App.tsx`, `producao.ts`, `producao.test.ts`, `producaoApi.ts`, `outbox.ts`, `ProducaoLancamentos.tsx`, `ProducaoConsulta.tsx`, `LancamentoModal.tsx`, `FichaVirolaModal.tsx`, `SeletorPessoaField.tsx`, `GaleriaFotosProducao.tsx`, `vite.config.ts`): 1. Novo grupo PRODUÇÃO no menu, migrando a lógica de liberação de qualidade do sistema legado NAV1 (Corte a Plasma, Chanfro, Calandra e Solda SAW nestes dois blocos; EVS/UT/Flange e etapas pós-UT chegam nos blocos seguintes); 2. Reaproveita a numeração torre/tramo já existente (`torreDaSerie`/`tramoDaSerie` em `projetos.ts` e as 345 unidades de `proj_tramos_gwjaco`) em vez de recriar a fórmula do NAV1 — a virola entra como o nível abaixo do tramo, semeada para o projeto inteiro (3.243 virolas, tabela `prod_virolas`); 3. Etapas viram DADO (`prod_etapas`, com `etapa_anterior_id` fazendo o encadeamento) em vez de código: acrescentar uma etapa nova é inserir uma linha; 4. Cabeçalho único `prod_lancamentos` para qualquer etapa (em vez de uma tabela por etapa como no NAV1), com RLS real "autor ou admin" (`form_pode_editar`), log de alteração campo a campo em `prod_alteracoes`, foto sempre comprimida e carimbada com data/hora (regra 1 do CLAUDE.md) e código `MODULO-DDMMYY-INDICE` (regra 2) gerado no banco; 5. Offline-first: fila de gravação (`src/lib/outbox.ts`, IndexedDB via `idb-keyval`) com idempotência por `client_id` (RPC `prod_registrar_lancamento` com `on conflict client_id do nothing`), reenviada ao voltar `online` e ao ganhar foco; 6. Service worker (`vite-plugin-pwa`, `registerType: autoUpdate`) faz precache do app shell para o SISTEN abrir mesmo sem sinal — navegação usa `NetworkFirst` (não o precache) para não colidir com a guarda de chunk stale do `ErrorBoundary`; 7. Ficha da Virola: linha do tempo da peça do corte à etapa atual, com fotos e histórico — rastreabilidade que existia como dado no NAV1 mas nunca era exibida.',
  },
  {
    data: '2026-09-11',
    resumo: 'Formulários > Almoxarifado > Recebimento e Contagem — Atualização Automática de Chegada Física no Almoxarifado (`RecebimentoAlmox.tsx`, `recebimentoAlmox.ts`, `recebimentoAlmoxApi.ts`, `localDb.ts`, `recebimentoAlmox.test.ts`): 1. No formulário F2 (Recebimento e Contagem / RCM), qualquer item marcado como conferido (ou entrega parcial) tem seu status de chegada física atualizado automaticamente em `almoxarifado_chegadas` ao salvar a conferência (novo registro ou edição); 2. A resolução do identificador `ri_po` é executada automaticamente cruzando o pedido e código de material com o cache SAP (`localDb.getEnrichedSAPRequisicoes()`) ou recuperando de `linhaRef`, gravando a data da conferência e usuário logado; 3. O detalhamento da conferência passa a exibir o selo "chegada almox" nos itens cuja chegada física está registrada; 4. Adicionados testes unitários em `recebimentoAlmox.test.ts` validando a extração dos `ri_po` para itens conferidos e descarte de avarias/não conferidos.',
  },
  {
    data: '2026-09-11',
    resumo: 'Suprimentos > Calc Impostos — Calculadora Fiscal para Uso/Consumo e Ativo Imobilizado (`CalcImpostos.tsx`, `calcImpostos.ts`, `calcImpostos.test.ts`, `pages.ts`, `moduleHomes.ts`, `App.tsx`, `diretrizes.ts`): 1. Criada a nova página e ferramenta fiscal `/suprimentos/calc-impostos` com motor rigoroso de apuração tributária (ICMS, PIS, COFINS e IPI) para aquisições destinadas a Uso e Consumo ou Ativo Imobilizado; 2. Implementadas com precisão as 8 fórmulas fiscais de precificação (Preço Bruto com IPI, IPI Apurado, Base de ICMS com fator de redução, ICMS, PIS, COFINS, Preço Líquido deduzindo tributos por dentro e Preço Líquido Unitário ajustado por Price Unit); 3. Presets rápidos de códigos fiscais típicos de ERP/SAP (C1, C2, C3, C4, C5, A3 e Isento); 4. Interface responsiva em duas colunas com cards KPI, barra visual de decomposição da NF, tabela discriminada de impostos e memória analítica passo a passo; 5. Ação de cópia instantânea da memória de cálculo para a área de transferência com toast de confirmação.',
  },
  {
    data: '2026-09-11',
    resumo: 'Suprimentos > Cotações e Mapa Comparativo / Navegação e Scroll Superior (`AnaliseCotacoes.tsx`, `MapaComparativo.tsx`, `diretrizes.ts`): 1. Adicionado botão "Ir para o topo" (na barra de ações ao fim da listagem de propostas e como botão flutuante com detecção de rolagem); 2. Duplicado o botão "Mapa comparativo" (com contagem de propostas e atalho) no rodapé após todas as cotações, eliminando a necessidade de rolar de volta para avançar de etapa; 3. Implementada barra de rolagem horizontal sincronizada no topo da tabela do mapa comparativo (`MapaComparativo.tsx`), permitindo navegar pelas colunas de fornecedores diretamente pelo cabeçalho da grade sem ter que rolar até o fim da página.',
  },
  {
    data: '2026-09-10',
    resumo: 'Administração > Gestão de APIs & IA — Prompt Editável da Extração Estruturada de Cotações (`ApiManagement.tsx`, `PromptsIaSection.tsx`, `iaPromptsApi.ts`, `extrair-cotacao`, migration `20260910220000_seed_prompt_extrair_cotacao.sql`): 1. Cadastrado o prompt padrão da Edge Function `extrair-cotacao` na tabela `ops_ia_prompts` com chave "extrair-cotacao" e título "Extração Estruturada de Cotações"; 2. A seção "Prompts de IA" no painel Gestão de APIs (/admin/apis) agora exibe a íntegra da instrução, regras de extração de 40 campos e formato JSON esperado, permitindo ao administrador ajustar o prompt, modelo e parâmetros em tempo real com versionamento automático e sem necessidade de deploy; 3. Atualizada a Edge Function `extrair-cotacao` para carregar dinamicamente a versão ativa de `ops_ia_prompts` com fallback seguro para a constante embutida; 4. Alinhada a descrição e segredos da API no catálogo de endpoints da tela.',
  },
  {
    data: '2026-09-10',
    resumo: 'Cotações > Importação de Propostas — Conversão Automática ao Carregar, Botão "Ver md" e Extração com IA (`pdfNativeExtract.ts`, `pdfNativeExtract.test.ts`, `ImportarPropostasPanel.tsx`, `ItemFilaRow.tsx`): 1. Implementada extração nativa de texto de PDFs no navegador via `pdfjs-dist` (custo R$ 0,00 e conversão instantânea em milissegundos para PDFs gerados por ERPs/sistemas), com fallback transparente para OCR com IA caso o arquivo seja escaneado ou foto; 2. Conversão automática ao carregar: ao soltar ou selecionar propostas, a conversão para Markdown inicia imediatamente em segundo plano; 3. Botão "Ver md": para arquivos já convertidos (ou recuperados do cache/duplicatas), a linha exibe o botão direto "Ver md" para inspecionar o Markdown e o documento original lado a lado; 4. Ação simplificada: removido o passo intermediário de conversão manual, mantendo na interface apenas o botão principal "Extrair cotação com IA"; 5. Correção de evento de clique em `handleExtrairCotacao` garantindo validação segura com `Array.isArray`.',
  },
  {
    data: '2026-09-10',
    resumo: 'Nova Solicitação — Tipo de Compra, Alinhamento com Almoxarifado e Crítica para Item Genérico (`NewRequest.tsx`, `solicitacoes.ts`, `solicitacoes.test.ts`): 1. "Direta" é agora a primeira opção de Tipo de Compra (`Direta`, `Estoque`, `Serviço`) e o formulário inicia sem nenhuma selecionada (`null`), exigindo escolha consciente do usuário antes do envio; 2. Ao selecionar "Estoque", exibe aviso e seleção obrigatória ("Avisou ao almoxarifado sobre a compra? [Sim, avisei / Não avisei]"), exceto quando o usuário logado pertence ao setor de Almoxarifado (`sector_id = 2`), registrando a confirmação na justificativa; 3. Quando o usuário marca "Item Genérico" em compras com tipo "Estoque", é exibida uma crítica visual em destaque orientando que itens de estoque necessitam de cadastro SAP para controle físico e inventário, com botão de atalho para "Cadastrar item no SAP".',
  },
  {
    data: '2026-09-10',
    resumo: 'Contratos > Demandas — Correção de RLS para Movimentação de Cards no Quadro Kanban (`TabDemandas.tsx`, `DemandaDetailModal.tsx`, `localDb.ts`, migration `20260910170000`): 1. Usuários do setor Jurídico ou com acesso liberado a Contratos (`page_access.sup_contratos`) tinham a movimentação de cards bloqueada por RLS no Supabase ao arrastar chamados criados por outros usuários, causando reversão imediata do card para "Aberto"; 2. Criada função SQL `pode_gerir_contratos()` e atualizada a policy `requests_update` em `core_solicitacoes` para autorizar a edição por membros do setor Jurídico (`sector_id = 17` ou nome correspondente), usuários com `sup_contratos` e membros do setor de destino do chamado (`target_sector_id`); 3. Em `localDb.ts`, `transitionRequestStatus` e `updateRequestStatus` agora recebem `actorId` com fallback seguro e associam o atendente automaticamente caso esteja desatribuído; 4. Adicionado feedback visual via Toast em `TabDemandas.tsx` e validação de sucesso no modal de detalhes.',
  },
  {
    data: '2026-09-09',
    resumo: 'RH > ASE - Hora Extra — Resolução Definitiva de Protocolos Duplicados e Concorrência (`rhApi.ts`, `RhAseHoraExtra.tsx`, trigger `trg_rh_ase_garantir_protocolo_unico`, `diretrizes.ts`): 1. Implementada trigger `BEFORE INSERT OR UPDATE` no Supabase (`trg_rh_ase_garantir_protocolo_unico`) que intercepta tentativas de salvar com `numero_protocolo` já existente e calcula automaticamente o próximo sequencial disponível (`-01`, `-02`), protegendo contra violações de chave única independentemente de versão em cache do navegador; 2. Em `salvarSolicitacaoASE`, adicionada leitura de retorno do protocolo persistido via `.select(\'numero_protocolo\')`, e caso haja conflito e os dados de setor/data não venham no patch, busca os dados da própria solicitação no banco para recalcular o protocolo com a sigla correta do setor; 3. Em `RhAseHoraExtra.tsx`, desacoplada a sincronização assíncrona do protocolo de modo a não atribuir prematuramente um protocolo com colisão no estado local durante seleção de cabeçalho; 4. Adicionadas dependências `markmap-view` e `markmap-common` em `package.json` para desbloquear o build de produção no CI/CD.',
  },
  {
    data: '2026-09-09',
    resumo: 'Solicitações > Redesenho Completo da Central de Solicitações (`SolicitacoesCentral.tsx`, `solicitacoesTabelaHelpers.ts`, `solicitacoesTabelaHelpers.test.ts`, `diretrizes.ts`): 1. Nova barra superior com pílulas de tipo (Todas, Compras, Cadastros SAP, Chamados) e alternador integrado de modos de exibição (Lista, Quadro Kanban e Calendário de prazos); 2. Barra unificada de busca e filtros refinados com rótulos superiores (Status com padrão "Abertas", Criticidade, Meu setor, Data e botão de limpeza); 3. Tabela moderna com 10 colunas: número em destaque (#5001001), tipo com ícone temático e tag em caixa alta, título e justificativa em duas linhas, solicitante com avatar de iniciais, setor, data de abertura com tempo relativo, prazo com aviso de vencimento em vermelho, pílula de criticidade e status, e menu de ações rápidas.',
  },
  {
    data: '2026-09-10',
    resumo: 'Formulários > Almoxarifado > Recebimento — Paleta das Tags/Chips (`RecebimentoAlmox.tsx`): as tags de status do módulo (OK, DIVERG., NCR, parcial, severidade) usavam a rampa `--abc-a/b/c`, que em `tokens.css` é **toda azul** (é a rampa ordinal ABC de gráfico) — daí "NCR" e "DIVERG." saírem lavanda/rosa lavado. Migradas para a escala reservada `--status-*` (`--status-good` verde / `--status-serious` laranja / `--status-critical` vermelho) com fundo `color-mix(... N%, transparent)`, mesmo padrão de `DivergenciaPmmPanel`/`CompraEvitavelPanel`. `StatusChip` reescrito (tons `ok`/`atencao`/`alerta`/`neutro`); badge "NCR" agora vermelho sólido com texto branco + ícone; item divergente = vermelho, parcial = laranja, conferido ok = verde.',
  },
  {
    data: '2026-09-10',
    resumo: 'Formulários > Almoxarifado > Recebimento e Contagem — Check "Parcial" por Item / Entrega Parcial do PO (`RecebimentoAlmox.tsx`, `recebimentoAlmox.ts`, migration `20260910140000`): 1. Nova coluna `alm_receb_conferencia_itens.parcial` e check "parcial" por linha — reaproveita a lógica de entrega parcial da Central de Compras (coluna `qtd_fornecida` da ZL0132): quando o lote que chegou ainda é MENOS que o pendente mas está certo (o resto vem depois), marca-se "parcial" e `classificarDivergencia` deixa de acusar `falta` — **não abre NC**; excedente e avaria continuam flagrando; `resumoConferencia` passa a contar `parciais`; 2. Ao "Puxar itens" de um PO que já tem entrega parcial, alerta em toast + selo por item ("Entrega parcial no PO — já recebido X de Y · pendente Z"); o `qtdRecebida` default já vem como `qtd_pedido − qtd_fornecida` (pendente descontado); 3. Visual: linha parcial ganha borda/realce âmbar + chip "parcial", distinta do verde (conferido ok) e do vermelho (divergência); contadores do formulário e do detalhamento mostram "N ok · N parcial · N diverg.".',
  },
  {
    data: '2026-09-10',
    resumo: 'UI > Visualizador de Imagens Padrão + Melhorias Visuais no Recebimento (`src/components/ui/Lightbox.tsx`, `Attachments.tsx`, `views/almoxarifado/RecebimentoAlmox.tsx`): 1. Novo componente `Lightbox` + hook `useLightbox()` — as imagens do SISTEN abrem **dentro do app** (overlay com Esc/setas/contador), nunca mais em outra aba; `AttachmentGallery` (Solicitações, Cadastros SAP, Helpdesk, Rastreio) e o módulo de Recebimento passam a usá-lo (o `<a target="_blank">` das miniaturas virou botão que abre o visualizador); 2. No detalhamento e nos formulários de Recebimento, item com divergência ganha **borda/tarja vermelha + tag "NCR"/tipo**, e item conferido sem divergência ganha **borda/realce verde + selo "conferido"**; chips de status coloridos padronizados (`StatusChip`: ok/alerta/info/neutro) para status da NCR, severidade, resumo da conferência; 3. Fotos nas linhas de item aparecem como **ícone pequeno com contagem** que abre o visualizador na mesma janela.',
  },
  {
    data: '2026-09-10',
    resumo: 'Formulários > Almoxarifado > Recebimento — Detalhamento, Multi-PO, Carimbo de Foto e NCR Editável (`RecebimentoAlmox.tsx`, `carimboFoto.ts`, `recebimentoAlmoxApi.ts`, migrations `20260910120000` e `20260910130000`): 1. Todo cartão (ficha cega, conferência, NCR) abre um modal de **detalhamento** read-only com o preenchimento e, no fim da janela, o **log de alterações** (o botão "Histórico" foi absorvido pelo detalhe); 2. A conferência aceita **vários POs** — campo "Adicionar PO" acumula pedidos, cada item guarda seu `nro_pedido` (nova coluna em `alm_receb_conferencia_itens`) e `alm_receb_conferencias.pedidos text[]` lista todos (principal = 1º, via helper `alm_receb_pedidos_ordenados` que deduplica preservando ordem); 3. Foto ligada a cada item (galeria por linha) com campo separado para a **foto geral** do recebimento; 4. Toda foto do módulo passa por `prepararFotoCarimbada` (`carimboFoto.ts`): canvas único que redimensiona para 1600px e **queima `DD/MM/AAAA HH:MM`** numa tarja no canto antes de codificar JPEG (PDF/HEIC caem no `prepareAttachment` sem carimbo); 5. NCR **editável** (`ModalNc` + RPC `alm_receb_editar_nc`, security definer, sem trava de autor pois a tratativa é de terceiros): status/severidade/tipo/responsável/descrição/resolução, **registrar ação** (observação + foto → entrada em `alm_receb_nc.acoes[]` com autor e timestamp) e fotos gerais; toda mudança loga em `alm_receb_alteracoes` (entidade `nc`), inclusive o atalho de status na lista.',
  },
  {
    data: '2026-09-09',
    resumo: 'Formulários > Almoxarifado — Recebimento de Material (novo módulo: `src/views/almoxarifado/RecebimentoAlmox.tsx`, `src/lib/recebimentoAlmox.ts`, `recebimentoAlmoxApi.ts`, migrations `20260909170000/170100/170200_*alm_recebimento*.sql`): 1. **F1 Ficha cega de volumes (RCV)** — contagem cega de volumes na doca da transportadora, `divergencia` automática quando contagem ≠ declarado ou avaria aparente; campo de transportadora com autocomplete (itens sem MIGO de `sup_diligenciamento_itens` + cadastro `sup_transportadoras` + cargas já lançadas, aceita digitar e memoriza), campos de texto sempre em MAIÚSCULAS, PO só dígitos, fotos opcionais (até 24 — migration `20260909170400` removeu a obrigatoriedade da RPC); 2. **F2 Recebimento e contagem (RCM)** — puxa a lista de itens do PO com dupla contingência (cache SAP `localDb.getEnrichedSAPRequisicoes()` → RPC `alm_receb_po_linhas` sobre `sap_zl0132_po` → digitação manual), valida quantidade item a item contra `qtd_pedido` − `qtd_ja_fornecida` com tolerância de ponto flutuante, check/foto/observação por item; 3. Divergência (falta, excedente, avaria, material trocado, fora do pedido) abre automaticamente uma **Não Conformidade de Recebimento (NCR)** consolidada — uma por conferência — em `alm_receb_nc`, com resumo dos itens e evidências; 4. Serve item de projeto (código 100000…) e de consumo no mesmo formulário; conferência de item de projeto exibe CTA "Registrar entrada em Projetos" que marca `encaminhado_projetos` e navega para `/almoxarifado/projetos/recebimento`; 5. Código dos registros gerado na RPC (`alm_receb_proximo_codigo`), padrão `MODULO-DDMMYY-INDICE` com índice reiniciando por dia e à prova de colisão entre aparelhos offline (`unique(codigo)` como rede final); 6. Edição pelo autor: só quem abriu o registro (ou admin) edita — RLS por tabela via `form_pode_editar` (migration `20260909170500`), espelhada no cliente por `podeEditarFormulario`; "Editar" reabre o modal preenchido e grava por `alm_receb_editar_carga`/`alm_receb_editar_conferencia` (recalculam divergência/status/contadores e abrem NCR se a conferência passou a divergir); toda edição é registrada em `alm_receb_alteracoes` (campo/de/para/quem/quando), exibida em "Histórico" no cartão; **excluir é lógico** (`excluido_em`) — sai da tela, permanece no banco; 7. RPCs transacionais (`alm_receb_registrar_carga`, `alm_receb_registrar_conferencia`) gravam cabeçalho + itens + NCR numa única transação; bucket privado `alm-recebimento` (espelha `proj-evidencias`), foto sempre comprimida (regra 1 do CLAUDE.md); a tela `/formularios/almoxarifado` é um hub de **cards** no mesmo padrão da Portaria (`PortariaHub`) — cada card abre uma vista dedicada e o formulário de lançamento abre como modal —, card do hub de Formulários ativado em `Formularios.tsx`, rota em `App.tsx`; migrations aplicadas (`20260909170000`/`170100`/`170200`/`170300` — esta revoga `execute` do papel `anon`, pois `revoke from public` não basta no Supabase).',
  },
  {
    data: '2026-09-09',
    resumo: 'Contratos & Demandas > Correção de Erro de Hook em TabDemandas (`vite.config.ts`, `TabDemandas.tsx`, `ViewQuadro.tsx`, `diretrizes.ts`): 1. Correção do erro de execução "Invalid hook call. Cannot read properties of null (reading \'useMemo\') at TabDemandas:484" originado por instâncias duplicadas de React geradas pelo pre-bundler do Vite entre módulos da aplicação e dependências CJS/ESM do `@dnd-kit/core`; 2. Configurada desduplicação mandatória de instâncias de `react` e `react-dom` em `resolve.dedupe` e otimização explícita de `@dnd-kit/core`, `@dnd-kit/utilities` e `@dnd-kit/accessibility` no `vite.config.ts`; 3. Extração de configuração estável de sensor (`SENSOR_POINTER_OPTIONS`) evitando recriações desnecessárias.',
  },
  {
    data: '2026-09-09',
    resumo: 'Suprimentos > Cadastros SAP — Tratamento de Solicitações Canceladas, Correção de SLA e Exclusão Definitiva (`CadastrosSap.tsx`, `localDb.ts`, `cadastrosSap.test.ts`, `diretrizes.ts`): 1. Na aba "Fila Pendente" de Cadastros SAP, excluídas da visualização solicitações canceladas, rejeitadas, resolvidas e fechadas, mantendo em fila estritamente chamados abertos e pendentes de atendimento; 2. Correção no cálculo de SLA para solicitações canceladas e rejeitadas, substituindo a contagem incorreta de atraso ("Atrasado XXh") pelo badge neutro "Cancelada" / "Rejeitada"; 3. Ajuste nos botões de ação ("Ver" para chamados encerrados em vez de "Atender ->") e ocultação dos formulários de triagem/atendimento em solicitações canceladas; 4. Implementação de exclusão definitiva (`localDb.deleteRequest`) com confirmação em modal (`ConfirmDialog`), removendo registros no Supabase e no cache local; 5. Purge automático de solicitações de teste legadas e canceladas.',
  },
  {
    data: '2026-09-10',
    resumo: 'RH > ASE - Hora Extra — Padronização de Protocolos com Setor e Índice Obrigatório (`rhApi.ts`, `RhAseHoraExtra.tsx`, `rhApi.test.ts`, `20260910020000_ase_migrar_codigos_indice.sql`): 1. Padronização oficial do protocolo no formato `ASE-DDMMAA-SETOR-INDICE` (Opção B, ex.: `ASE-090926-PROD-01`, `ASE-090926-PROD-02`), garantindo que todos os registros possuam índice sequencial de no mínimo 2 dígitos desde a primeira ocorrência do dia; 2. Migração completa e segura de 100% dos registros passados vigentes no Supabase para o padrão com índice (`-01`, `-02`), eliminando códigos estáticos e inconsistências no histórico; 3. Isolamento dos registros excluídos com prefixo `ASE-DEL-...` para liberar a restrição de unicidade (`rh_ase_solicitacoes_numero_protocolo_key`) contra colisões com novas solicitações; 4. Ativação de trigger de integridade no PostgreSQL para resolução atômica de concorrência e incremento sequencial automático em caso de tentativas simultâneas.',
  },
  {
    data: '2026-09-09',
    resumo: 'Suprimentos > Rastreio de Compras — Tag e Observação de Item Genérico na Tabela e Detalhes (`rastreio.ts`, `RastreioCompras.tsx`, `RastreioTable.tsx`, `RastreioDetailModal.tsx`, `rastreio.test.ts`, `diretrizes.ts`): 1. Na listagem de Rastreio de Compras (tabela desktop e cards mobile), itens genéricos vinculados a solicitações do SISTEN com `is_generic: true`, com observação prefixada com "ITEM GENÉRICO:" ou identificados com tags `[GENÉRICO]`/`[IG]` passam a exibir a tag destacada "Item Genérico" junto ao código do material; 2. Exibição da especificação/observação técnica do solicitante em itálico logo abaixo da descrição breve do item; 3. No modal de detalhes do rastreio (`RastreioDetailModal.tsx`), adicionada badge de Item Genérico no cabeçalho e campo dedicado com a especificação original do solicitante; 4. Suporte na busca textual do rastreio para filtrar por itens genéricos ("generico" / "genérico") e termos contidos na observação técnica.',
  },
  {
    data: '2026-09-09',
    resumo: 'Suprimentos > Cadastros SAP — Campo de Observações/Andamentos sem Pausar SLA e Conversa da Solicitação (`CadastrosSap.tsx`, `localDb.ts`, `cadastrosSap.test.ts`): 1. Adicionado campo dedicado para "Observações / Andamento" no painel de atendimento do chamado em `CadastrosSap.tsx`, permitindo ao atendente registrar andamentos (ex.: "Chamado aberto no Astrein nº 507203") diretamente na conversa da solicitação sem alterar o status e sem pausar a contagem de SLA; 2. Diferenciação visual clara entre "Observações / Andamento" (SLA ativo) e "Solicitar Esclarecimento" (que pausa o SLA ao transicionar para "Aguardando Solicitante"); 3. Exibição da linha do tempo da conversa e andamentos da solicitação diretamente no painel lateral de detalhes; 4. Reativação automática do SLA para "Em Atendimento" caso o solicitante responda a um chamado de cadastro SAP em aguardo; 5. Testes unitários cobrindo o fluxo de observações e pausamento/retomada de SLA.',
  },
  {
    data: '2026-09-09',
    resumo: 'Suprimentos > Cadastros SAP — Permissão RLS no Supabase e Resiliência na Gestão de Solicitações (`CadastrosSap.tsx`, `localDb.ts`, `20260909120000_core_solicitacoes_cadastro_sap_rls.sql`): 1. Correção de política de RLS em `core_solicitacoes`: criada função segura `pode_gerir_cadastro_sap()` e `requests_pode_editar()` garantindo que analistas e responsáveis por cadastros SAP (com permissão `sup_cadastros_sap` em `page_access` ou `aprovador_cadastro_sap`) bem como atendentes atribuídos (`atendente_id`) e compradores (`comprador_id`) possam assumir, pausar SLA ("Solicitar Esclarecimento") e resolver solicitações sem violação de segurança do PostgreSQL; 2. Ajustado `assignAtendente` em `localDb.ts` para retornar `Promise<boolean>` com rollback do cache local em caso de falha de persistência, e adicionada validação com mensagem de erro amigável em `CadastrosSap.tsx`.',
  },
  {
    data: '2026-09-09',
    resumo: 'RH > ASE - Hora Extra — Resolução de Concorrência e Protocolos Únicos (`rhApi.ts`, `RhAseHoraExtra.tsx`, `rhApi.test.ts`): 1. Implementadas funções `calcularProximoProtocoloAse`, `obterProtocolosAseExistentes` e `obterProximoProtocoloAseDisponivel` para calcular automaticamente o próximo protocolo disponível com sufixos sequenciais (`-01`, `-02`, etc.) quando múltiplos formulários são abertos ou salvos para o mesmo setor na mesma data; 2. Salvamento resiliente a concorrência em `salvarSolicitacaoASE`: captura violação da restrição de chave única do PostgreSQL (`rh_ase_solicitacoes_numero_protocolo_key`), recalcula com o próximo sufixo livre e retenta com sucesso sem travar o usuário; 3. Atualização assíncrona do protocolo no formulário `RhAseHoraExtra.tsx` e garantia de repasse do protocolo persistido ao envio por e-mail no Outlook; 4. Cobertura de testes unitários para casos de concorrência e sufixos sequenciais em `rhApi.test.ts`.',
  },
  {
    data: '2026-09-09',
    resumo: 'Admin > Cadastros Gerais > Suprimentos — Filtro de Grupo de Compradores na Barra de Ferramentas (`GestaoGrupoComprador.tsx`, `diretrizes.ts`): 1. Adicionado seletor dropdown dedicado para "Comprador" (Grupo de Compras) na barra de ferramentas e filtros da tela de Grupos Compradores x Mercadorias; 2. Sincronização bidirecional instantânea entre o seletor dropdown e os cards analíticos superiores por comprador; 3. Inclusão de botão dinâmico para limpar todos os filtros ativos; 4. Layout flexível com quebra harmoniosa em telas de diferentes resoluções.',
  },
  {
    data: '2026-09-08',
    resumo: 'Suprimentos > Central de Compras / Cotação por E-mail (Outlook, WhatsApp & Clipboard) para Itens Genéricos (`centralComprasSisten.ts`, `Compras.tsx`, `centralComprasSisten.test.ts`, `diretrizes.ts`): 1. Na formatação dos itens da Carta Convite / cotação por Outlook, WhatsApp e cópia de texto, itens genéricos vinculados a solicitações do SISTEN mantêm o código do material SAP, mas substituem a descrição breve do catálogo pelo texto da observação da solicitação (desformatado sem o prefixo "ITEM GENÉRICO:"); 2. Adicionada a tag compacta `[IG]` junto à descrição do material; 3. O campo "Texto Técnico:" é mantido em branco para itens genéricos, evitando a poluição com textos genéricos do catálogo SAP.',
  },
  {
    data: '2026-09-08',
    resumo: 'Cadastros SAP — Atualização de Fornecedor e Código de Resposta Dinâmico (`NewRequest.tsx`, `CadastrosSap.tsx`, `localDb.ts`, `types.ts`, `database.types.ts`, `exportCadastroSapPdf.ts`, `RequestDetailsModal.tsx`, `RequestDetailPanel.tsx`, `20260908150000_cadastro_sap_atualizacao_e_codigo.sql`): 1. Nova Solicitação (Cadastro SAP): se selecionado tipo "Fornecedor", inclusão de seletor segmentado entre "Novo Cadastro" e "Atualização de cadastro"; 2. No modo "Atualização de cadastro": exibição do campo obrigatório "Código Fornecedor SAP", inclusão do prefixo "NOVO " nos campos cadastrais e conversão deles em opcionais, permitindo ao solicitante preencher estritamente o que vai mudar; 3. Página Cadastros SAP (`CadastrosSap.tsx`): adaptação dinâmica do campo de código gerado ao resolver o chamado ("Cód. Material SAP" para itens e "Cód. Fornecedor SAP" para fornecedores), salvando o código gerado no registro e exibindo-o na tela de detalhes e no PDF exportado.',
  },
  {
    data: '2026-09-08',
    resumo: 'Demandas — Novo Módulo de Gestão de Tarefas e Quadros estilo Planner/Trello (`DemandasWorkspace.tsx`, `DemandasMinhas.tsx`, `demandasApi.ts`, `demandasAcesso.ts`, `demandasQuadro.ts`, `components/demandas-modulo/`, `dem_demandas`): 1. Novo módulo de topo "Demandas" no menu lateral do SISTEN com rotas "/demandas" (quadros e workspace) e "/demandas/minhas" (central de tarefas do usuário logado); 2. Gestão visual completa de quadros com 3 modos de visualização: Quadro Kanban com drag-and-drop por bucket, Grade tabular com filtros rápidos e Calendário mensal de prazos; 3. Modelo de governança e permissões (`demandasAcesso.ts`): visibilidade padrão por setor de origem do quadro com suporte a quadros compartilhados entre setores e permissão ampliada para gestores configurada pelo admin via Governança ("Setores de Demandas"); 4. Suporte a buckets customizados com cores temáticas, checklists, etiquetas coloridas, comentários com histórico auditável, atribuição de múltiplos responsáveis e priorização (Urgente, Alta, Média, Baixa); 5. Criação das tabelas relacionais `dem_quadros`, `dem_buckets`, `dem_tarefas`, `dem_comentarios` e `dem_historico` no Supabase com migrations e suíte de testes unitários com 100% de aprovação.',
  },
  {
    data: '2026-09-08',
    resumo: 'Almoxarifado, Jurídico & Administração (`PlanilhaSapUploadButton.tsx`, `Estoque.tsx`, `Movimentacoes.tsx`, `juridico.ts`, `NewRequest.tsx`, `pages.ts`, `AdminPanel.tsx`): 1. Almoxarifado: botão de importação direta de planilhas SAP nas telas de Posição de Estoque (ZL0024 - substituição integral) e Movimentações (MB51 - modo upsert/novos registros), controlado pela nova permissão individual `almox_importar_planilhas` em Módulos de Acesso; 2. Helpdesk Jurídico: inclusão da categoria "Assinatura de Documento" para envio direto de documentos já finalizados, tornando opcionais os campos tipo de contrato, fornecedor/terceiro e descrição detalhada; 3. Navegação: reordenação dos itens no menu Solicitações ("Nova Solicitação" antes de "Aprovações"); 4. Painel Administrativo: correção de Temporal Dead Zone (TDZ) no filtro de usuários ao acessar `getRoleLabel` durante a inicialização do componente.',
  },
  {
    data: '2026-09-07',
    resumo: 'Diretrizes do Sistema — Cobertura Integral de Todos os Módulos do SISTEN (`diretrizes.ts`, `Diretrizes.tsx`): 1. Atualização completa do manual técnico das Diretrizes incluindo todos os domínios e páginas ativas do sistema; 2. Novos domínios cadastrados: Logística & Expedição (carregamento de tramos, 3 horários, auto-save e fotos), RH & Departamento Pessoal (ASE de Horas Extras, relatório gerencial e tabelas mestre), SSMA (desvios RID, classificação de risco e tratativas) e Facilities (hub, rotas de transporte, materiais da vigilância e serviços); 3. Inclusão de páginas faltantes em domínios existentes: Almoxarifado > Abrir RM (tradução SAP, depósitos 0001/0050, itens genéricos e lotes de exportação), Suprimentos > Análise de Cotações, Histórico de Preços, Vínculos & Auditoria de Cotações e Pendências de Processamento, Solicitações > Painel de Aprovações e Governança, e Administração > Cadastros Gerais (Vigilantes, E-mails Outlook, Níveis de Mercadorias e Lead Time) e Gestão de APIs & IA; 4. Expansão do módulo Portaria com cobertura detalhada de todos os 6 formulários (Hub com métricas ao vivo, Passagem de Plantão, Transportes, Ferramental de Terceiros, Carretas de Chapas, Ocorrências e Briefing); 5. Registro de novos ícones temáticos Lucide no componente de renderização das diretrizes.',
  },
  {
    data: '2026-09-07',
    resumo: 'Almoxarifado > Abrir RM — Conclusão de Ajuste no SAP e Liberação para Reexportar (`AbrirRm.tsx`, `almoxarifadoRmApi.ts`, `almoxarifadoRmApi.test.ts`, `almox_rm_exportacao_solicitacoes`, `diretrizes.ts`): 1. Ações dedicadas para o grupo "Editar no SAP" (`concluirAjusteSapRm` e `liberarParaExportarRm`) quando uma solicitação é editada após ter sido exportada em lote de RM; 2. "Concluir ajuste": permite ao almoxarife/comprador confirmar que a correção foi realizada diretamente no SAP, finalizando a pendência sem gerar nova linha na planilha, com registro auditável de quem e quando concluiu (`concluido_em`, `concluido_por_id`, `concluido_por_nome`); 3. "Habilitar Exportar": para solicitações cuja RM ainda não havia sido criada no SAP, remove o registro do grupo "Editar no SAP" e o devolve para a fila ativa de exportação da planilha (`liberado_exportar_em`, `liberado_exportar_por_id`, `liberado_exportar_por_nome`), mantendo todo o histórico de reabertura; 4. Tabela `almox_rm_exportacao_solicitacoes` no Supabase atualizada com as novas colunas de controle e suíte de testes unitários com 100% de cobertura.',
  },
  {
    data: '2026-09-07',
    resumo: 'Documentação & Capacitação — Manual Sistêmico do Solicitante (`docs/manual/manual_solicitante.html`, `manual_solicitante_sisten.pdf`, `docs/manual/images/`, `diretrizes.ts`): 1. Disponibilizado o Manual Oficial do Solicitante do SISTEN em formatos HTML responsivo e PDF de alta qualidade para capacitação dos colaboradores; 2. Cobertura detalhada e ilustrada do fluxo completo: Login, Navegação Inicial, Busca no Catálogo SAP com chips AND e realce, Nova Solicitação de Compra (itens normais e genéricos, observações padronizadas, upload e compressão de fotos/PDFs), Cadastro de Novos Itens no SAP, Chamados de Helpdesk e Formulário de Desvios RID (SSMA); 3. Fluxogramas visuais do ciclo de vida das requisições, matriz de criticidade (SLA) e boas práticas operacionais.',
  },
  {
    data: '2026-09-06',
    resumo: 'Compras > Banco de Imagens — Anexos de Itens Genéricos com Nome "Uso Genérico" (`Attachments.tsx`, `localDb.ts`, `NewRequest.tsx`, `anexosGenericos.test.ts`, `diretrizes.ts`): 1. Quando uma imagem ou documento PDF é anexado a um item marcado como genérico em Nova Solicitação, o anexo é nomeado e identificado de forma unificada como "Uso Genérico"; 2. Na funcionalidade "Buscar imagem" (modal "Imagens já enviadas"), itens que foram anexados a itens genéricos passam a exibir obrigatoriamente o nome "Uso Genérico", acompanhado de badge sólida vermelha "Uso Genérico" sobre a miniatura e destaque em borda; 3. O modal de busca de anexos já enviados passa a exibir tanto imagens quanto arquivos PDF correspondentes ao código de material, renderizando ícone ilustrativo de PDF quando for documento; 4. Ao selecionar o anexo do banco, o nome "Uso Genérico" é mantido na listagem de anexos vinculados e devidamente gravado no banco de dados; 5. Ajustada a verificação do código SAP para que qualquer código preenchido habilite o botão "Buscar imagem".',
  },
  {
    data: '2026-09-06',
    resumo: 'Compras > Item Genérico com Código SAP Vinculado, Observação Padronizada e Destaque Visual em Vermelho (`NewRequest.tsx`, `RequestDetailPanel.tsx`, `SolicitacoesCentral.tsx`, `Aprovacoes.tsx`, `AbrirRm.tsx`, `solicitacoes.ts`, `solicitacoes.test.ts`, `diretrizes.ts`): 1. Em Nova Solicitação, ao marcar "Item Genérico", o código SAP do material selecionado é preservado e utilizado normalmente na solicitação; caso o item ainda não tenha código, disponibiliza botão direto para vincular o código SAP do catálogo de referência; 2. A observação do item genérico passa a receber automaticamente o prefixo padronizado "ITEM GENÉRICO: [OBS]", preservando qualquer especificação adicional digitada pelo usuário e forçando a descrição do material em caixa alta (uppercase); 3. Destaque visual ostensivo em vermelho (bordas, container de fundo, badges sólidas "ITEM GENÉRICO" e tipografia em caixa alta) implementado na Janela de Solicitações (RequestDetailPanel e cards da fila), Janela de Aprovações (painel de inspeção de itens e cards de decisão) e Janela de Abrir RM (cards de solicitação, tabela expandida de itens e modal de prévia da planilha SAP) para imediata identificação por aprovadores, compradores e almoxarifes.',
  },
  {
    data: '2026-09-06',
    resumo: 'Aprovações > Sinalização de Solicitação Editada após Aprovação Prévia (`Aprovacoes.tsx`, `SolicitacoesCentral.tsx`, `RequestDetailPanel.tsx`, `solicitacoes.ts`, `solicitacoes.test.ts`, `diretrizes.ts`): 1. Implementada detecção inteligente (`foiEditadaAposAprovacao`) para identificar solicitações de compra que retornaram à fila de aprovação após terem sido editadas pelo solicitante quando já haviam sido aprovadas anteriormente; 2. Exibição de aviso/badge "Editada" com ícone `FileEdit` ao lado do status "Aguardando aprovação" no cabeçalho de inspeção do painel de aprovações, nos cards da lista lateral e no modal de detalhes expandido; 3. Inclusão de banner explicativo na Estação de Decisão do Gestor alertando sobre as alterações e recomendando a conferência do histórico antes de nova deliberação; 4. Reflexo da sinalização "Editada" na Central de Solicitações e no painel lateral de detalhes de compras.',
  },
  {
    data: '2026-09-06',
    resumo: 'Solicitações > Edição de Compra — Correção de Publicação no Supabase (`localDb.ts`, `NewRequest.tsx`, `diretrizes.ts`): 1. Corrigido erro 400 Bad Request (PGRST204: "Could not find the \'items\' column of \'core_solicitacoes\' in the schema cache") que ocorria ao salvar a edição de uma solicitação de compras; 2. O payload do formulário continha a propriedade agregada `items`, que era mesclada ao objeto da solicitação e enviada indevidamente no upsert da tabela `core_solicitacoes` (cujos itens pertencem à tabela filha `core_solicitacoes_itens`); 3. Tratamento defensivo aplicado em `saveRequestEdit` e `sanitizeRequestRow` no `localDb.ts` e na chamada em `NewRequest.tsx`, garantindo que campos agregados e transientes sejam excluídos antes de qualquer sincronização com o banco de dados.',
  },
  {
    data: '2026-09-06',
    resumo: 'Almoxarifado > Abrir RM — Prévia Interativa da Planilha Antes de Exportar (`AbrirRm.tsx`, `almoxarifadoRm.ts`, `diretrizes.ts`): 1. Ao selecionar as solicitações e clicar em "Exportar planilha", abre-se um modal de pré-visualização completa com todas as colunas oficiais exigidas pelo SAP (`RM_COLUNAS`), permitindo conferência minuciosa antes do download; 2. Barra superior com resumo executivo do lote (solicitações marcadas, total de linhas a gerar) e badges de consistência com contadores de itens sem código SAP e itens utilizando comprador padrão 575*; 3. Tabela estilizada com cabeçalho fixo, suporte a rolagem vertical, dados tabulares de alta legibilidade, destaque por cores nas classificações e compradores, e truncamento elegante de justificativas longas com tooltip; 4. A exportação definitiva (.xlsx) e a gravação de auditoria no log de lotes ocorrem exclusivamente após a confirmação no botão "Confirmar e Exportar Planilha".',
  },
  {
    data: '2026-09-06',
    resumo: 'Nova Solicitação > Catálogo SAP — Busca Cumulativa por Chaves (Chips AND) e Realce de Termos na Descrição (`MaterialSearchModal.tsx`, `diretrizes.ts`): 1. Padronização do campo de busca com a experiência oficial do Catálogo SAP (`Materials.tsx`): digitação de termos/palavras-chave gera chips independentes de busca cumulativa AND (ao pressionar Enter ou clicar em Adicionar), limpando o campo e habilitando imediatamente a digitação da próxima chave; 2. Suporte a remoção individual de chaves por botão "X", remoção rápida via tecla Backspace com campo vazio e botão "Limpar chaves"; 3. Realce visual dinâmico com `<mark>` estilizado em amarelo nas palavras-chave encontradas na descrição do material, texto técnico e código SAP, com suporte a equivalência sem acento.',
  },
  {
    data: '2026-09-06',
    resumo: 'Almoxarifado > Abrir RM — Resolução Dinâmica de Grupos de Mercadorias e Compradores SAP (`AbrirRm.tsx`, `almoxarifadoRmApi.ts`, `almoxarifadoRmApi.test.ts`, `diretrizes.ts`): 1. Correção do elo de resolução do comprador responsável (EKGRP) por item: o catálogo geral de materiais do SAP (`sap_zl0169_162_catalogo` com mais de 452k linhas) não é baixado para o cache local do navegador para evitar alto consumo de dados (egress); com isso, `localDb.getMaterials()` ficava vazio e os itens da RM (como as lixeiras MATNR 1042290, 1042292, 1042298) não encontravam o grupo de mercadorias no cache local, caindo indevidamente no comprador padrão 575*; 2. Nova função `buscarGruposMercadoriaPorCodigosSap` busca sob demanda no Supabase apenas os códigos SAP presentes nas solicitações aprovadas da tela, com indexação flexível de zeros à esquerda; 3. A tabela de visualização de itens agora exibe o código do Grupo de Mercadorias (ex.: M05002005) diretamente abaixo do MATNR e o comprador correto (ex.: 358 - Isadora) sem alerta falso de falta de cadastro.',
  },
  {
    data: '2026-09-06',
    resumo: 'Admin > Cadastros Gerais > Suprimentos — Reclassificação e Refinamento de Serviços de Manutenção Terceirizada (`cadastro_grupo_mercadoria`, `sup_grupo_comprador_mercadorias`, `grupoMercadoriaApi.ts`, `grupoCompradorApi.ts`, `diretrizes.ts`): 1. Desagrupamento completo dos 61 grupos sob a antiga denominação genérica "Manutenção Terceirizada" em 7 novas subcategorias especializadas para Engenharia, Obras e Serviços: (a) "Subempreiteiros - Obras Civis" (terraplenagem, concreto, fundações, drenagem, contenção, túneis, pavimentação); (b) "Subempreiteiros - Montagem e Instalações" (montagem mecânica, elétrica, linhas de transmissão, dutos, tubulação, AVAC); (c) "Subempreiteiros - Acabamentos e Edificações" (coberturas, vidros, carpintaria, forros, revestimentos); (d) "Subempreiteiros - Apoio e Mão de Obra" (mão de obra geral, preliminares, chave na mão); (e) "Manutenção e Assistência Técnica" (assistência técnica nacional/estrangeira, reparos de equipamentos); (f) "Manutenção de Frotas e Veículos" (colisão/funilaria, borracharia/pneus, lavagem e abastecimento de frotas); (g) "Ensaios e Controle Tecnológico" (ensaios de laboratório); 2. Reclassificação de serviços ambientais, segurança contra incêndio e limpeza predial para suas respectivas categorias oficiais; 3. Atualização da taxonomia oficial em `TAXONOMIA_NIVEIS_PADRAO` e matriz de sugestão por comprador (`REGRAS_SUGESTAO_COMPRADOR_NIVEL2`); 4. Sincronização automática em tempo real com `sup_grupo_comprador_mercadorias`.',
  },
  {
    data: '2026-09-06',
    resumo: 'Admin > Cadastros Gerais > Suprimentos — Análise e Saneamento da Classificação Nível 2 dos Grupos de Mercadorias (`cadastro_grupo_mercadoria`, `sup_grupo_comprador_mercadorias`, `grupoMercadoriaApi.ts`, `diretrizes.ts`): 1. Análise detalhada dos 1.404 grupos de mercadorias no banco de dados e correção de distorções históricas; 2. Criação das subcategorias "Hospitalar" e "Medicamentos" em CONSUMÍVEL (transferindo medicamentos M04001003 e hospitalares B33/M04 que estavam indevidamente em Equipamentos de Processo e EPI); 3. Reclassificação de Tubulações, Flanges, Conexões e Válvulas (família M07 com 44 grupos) para ESTRUTURAL / "Tubulação e Conexões" (estavam incorretamente como Químicos e Gases); 4. Reclassificação de Cimento, Areia, Brita, Argamassa, Concreto e Madeira (M08001, B08, B11, B41) para "Materiais de Construção"; 5. Correção de EPIs, EPCs e Uniformes (M11) para CONSUMÍVEL / "EPI - Segurança" (estavam em ESTRUTURAL); 6. Correção de Ferramentas manuais, elétricas e pneumáticas (M14) para CONSUMÍVEL / "Ferramentas" e Abrasivos para "MRO - Manutenção"; 7. Reclassificação de Instrumentação e Controle (M12) para ESTRUTURAL / "Elétrica e Instrumentação" e Telecom para "TI e Informática" (estavam em Móveis e Instalações); 8. Correção de Caldeiras, Vasos e Bombas (M03) para ESTRUTURAL / "Equipamentos de Processo" (estavam em Elétrica); 9. Reclassificação de Peças de Manutenção e Combustíveis (E02) para "MRO - Manutenção"; 10. Sincronização automática em tempo real com a tabela mestre de vínculos de compradores (`sup_grupo_comprador_mercadorias`).',
  },
  {
    data: '2026-09-06',
    resumo: 'Admin > Cadastros Gerais > Suprimentos — Seleção em Massa e Edição de Comprador em Lote (`GestaoGrupoComprador.tsx`, `grupoCompradorApi.ts`, `grupoCompradorApi.test.ts`, `diretrizes.ts`): 1. Checkboxes interativos de seleção individual por linha com destaque visual e cabeçalho com seleção de todos da página e indicador indeterminado; 2. Barra de ações em lote dinâmica com contador de selecionados, opção para selecionar todos os registros filtrados de uma vez e limpeza de seleção; 3. Modal de edição de comprador em massa com dois modos: atribuição direta de um único comprador a todos os selecionados, ou aplicação automática da sugestão inteligente por Níveis 1 e 2 para cada grupo selecionado; 4. Operações atômicas no Supabase via `in(id, ids)` e sincronização instantânea em tela com notificação via Toast.',
  },
  {
    data: '2026-09-06',
    resumo: 'Admin > Cadastros Gerais > Suprimentos — Integração de Níveis 1 e 2 com Sugestão Inteligente de Comprador (`GestaoGrupoComprador.tsx`, `grupoCompradorApi.ts`, `sup_grupo_comprador_mercadorias`, `diretrizes.ts`): 1. Adicionadas as colunas "Nível 1 (Classificação)" e "Nível 2 (Subcategoria)" na tabela de vínculos de grupos compradores, alinhadas visualmente com o padrão de Níveis de Mercadorias; 2. Filtros interativos de Nível 1 e Nível 2 com lista dinâmica de subcategorias alimentada pelo cadastro mestre; 3. Sugestão automática de comprador responsável baseada em Nível 2 (prioritário por regras de negócio e frequência histórica) com fallback por Nível 1, exibindo banner contextual no modal e botão de ação rápida (✨) por linha para aplicar comprador recomendado com 1 clique; 4. Migração e sincronização de dados no Supabase para preenchimento de `classificacao_nivel2` em todos os vínculos existentes; 5. Suporte a Nível 1 e Nível 2 no modal de cadastro/edição e exportação CSV.',
  },
  {
    data: '2026-09-06',
    resumo: 'Admin > Cadastros Gerais > Suprimentos — Agrupamento em Níveis do Grupo de Mercadorias (`CadastrosAdmin.tsx`, `GestaoNiveisMercadorias.tsx`, `grupoMercadoriaApi.ts`, `cadastro_grupo_mercadoria`, `database.types.ts`, `types.ts`, `diretrizes.ts`): 1. Nova sub-janela sob o botão "Níveis de Mercadorias" na aba Suprimentos para gerir a taxonomia hierárquica oficial de grupos de mercadorias SAP (`cadastro_grupo_mercadoria`); 2. Adicionada a coluna `classificacao_nivel2 text` com índices dedicados (`classificacao_nivel1`, `classificacao_nivel2`) e políticas de gravação (`cadastro_grupo_mercadoria_write`); 3. Carga e mapeamento completo dos 1.404 grupos de mercadorias com Nível 1 (CONSUMÍVEL, ESTRUTURAL, SERVIÇO, IMOBILIZADO, FRETE) e 23 subcategorias de Nível 2 (ex.: MRO - Manutenção, Tubulação e Conexões, EPI - Segurança, TI e Informática, etc.); 4. Suporte dinâmico à opção "+ Outro..." no Nível 2 (Subcategoria): abre campo de digitação inline na linha da tabela ou nos modais (individual e em lote), gravando a nova subcategoria no Supabase e integrando-a automaticamente às listas suspensas (dropdowns) de todos os demais registros e filtros em tempo real; 5. Painel com cards analíticos de KPI por Nível 1 com filtragem interativa instantânea, busca textual em múltiplos campos, tabela paginada com seletores inline em tempo real, modal de edição e cadastro de novo grupo, e exportação completa em CSV.',
  },
  {
    data: '2026-09-06',
    resumo: 'Suprimentos — Inativação da Compradora Jamille (`sup_compradores`, `compradores`, `localDb.ts`, `GestaoGrupoComprador.tsx`, `grupoCompradorApi.ts`, `diretrizes.ts`): 1. Adicionada a coluna `ativo` na tabela `sup_compradores` e na view `compradores`, marcando a compradora Jamille (`grupo_compras = 602`) como inativa (`ativo = false`); 2. Atualização dos formulários de cadastro e reatribuição de grupos para desabilitar a seleção de compradores inativos para novos vínculos; 3. Card analítico de Jamille passa a exibir o selo "(Inativo)" e estilo pontilhado com opacidade reduzida; 4. Exclusão de 602 do retorno de compradores ativos em `localDb.ts`.',
  },
  {
    data: '2026-09-06',
    resumo: 'Admin > Cadastros Gerais > Suprimentos — Gestão e Cadastro de Grupos Compradores (`CadastrosAdmin.tsx`, `GestaoGrupoComprador.tsx`, `grupoCompradorApi.ts`, `sup_grupo_comprador_mercadorias`, `types.ts`, `diretrizes.ts`): 1. Nova sub-janela sob o botão "Grupos Compradores" na aba Suprimentos para gerir o vínculo de grupos de mercadorias SAP (`grp_mercads` / `grupo_de_mercadorias`) aos códigos de compradores (`grupo_compras`: 358 - Isadora, 575 - André, 314 - Itana, 602 - Jamille, 610 - Giulia); 2. Análise histórica e carga inicial automatizada com base nos pedidos e requisições realizados no recorte de 05/2026 até hoje (123 grupos mapeados com volumes de pedidos, requisições e valores calculados), atendendo às diretrizes de atribuição (ex.: EPI M11003002 atribuído ao comprador 358 e Medicamentos M04001003 atribuído ao 575); 3. Painel analítico com KPIs interativos por comprador (filtro rápido por clique), busca textual em múltiplos campos, modal de cadastro/edição com busca integrada no catálogo SAP (`cadastro_grupo_mercadoria`), seletor inline de reatribuição imediata por linha, alternância de status ativo/inativo e exportação completa em CSV.',
  },
  {
    data: '2026-09-06',
    resumo: 'Solicitações — Destaque Visual para Compras Pendentes de Aprovação (`SolicitacoesCentral.tsx`, `diretrizes.ts`): 1. Compras com aprovação pendente (`status = pendente`) ou em revisão exibem coloração rebaixada/apagada (`var(--surface-sunken)`), borda tracejada e opacidade suave com transição fluida no hover; 2. Exibição de selo proeminente "Aguardando aprovação" (com ícone de relógio e alto contraste em ambos os temas) no cabeçalho dos cartões da fila e na janela suspensa de detalhes; 3. Limpeza do rodapé dos cartões não aprovados para eliminar rótulo duplicado redundante.',
  },
  {
    data: '2026-09-05',
    resumo: 'Usabilidade & Governança — Padronização Universal de Confirmação de Exclusão e Toast com Desfazer de 6 Segundos (`Toast.tsx`, `index.css`, `ConfirmDialog.tsx`, `Attachments.tsx`, `ContratoDetailModal.tsx`, `UsersByModuleView.tsx`, `NewRequest.tsx`, `Portaria*.tsx`, `Facilities*.tsx`, `LogisticaExpedicao.tsx`, `Rh*.tsx`, `SsmaRid*.tsx`, `CadastrosAdmin.tsx`, `AdminPanel.tsx`): 1. Eliminação total de diálogos nativos bloqueantes (`window.confirm`) em todo o ecossistema SISTEN, substituindo-os pelo componente não-bloqueante `ConfirmDialog` estilizado e acessível; 2. Novo método `toast.undo(mensagem, onUndo, 6000)` integrado ao sistema global de notificações, exibindo balão com botão "Desfazer" e barra de progresso animada de contagem regressiva de 6 segundos; 3. Cobertura completa de restauração imediata (soft-delete reverso ou recriação com dados em memória) nas exclusões de: portaria (transportes, equipamentos, carretas, relatórios/plantão, passagens e briefings com participantes), facilities (serviços, rotas, materiais), logística (carregamentos, tramos e fotos), RH (solicitações ASE, itens de hora extra, percentuais HE, turnos e setores), SSMA (desvios RID e evidências fotográficas), cadastros administrativos (prazos de entrega, transportadoras, vigilantes, gatilhos de e-mail), anexos de requisição e contratos, e itens da cesta de compras.',
  },
  {
    data: '2026-09-05',
    resumo: 'Correção — cliente de serviço do Supabase adotava a sessão do usuário logado (`supabaseClient.ts`, `localDb.ts`): 1. `supabaseAdmin` era criado sem opções de auth e, por isso, dividia a mesma chave de sessão do `localStorage` com o cliente normal: as chamadas ao PostgREST saíam com o JWT do usuário logado em vez da service_role, caíam na RLS e voltavam 403 — enquanto `auth.admin.*` continuava funcionando, porque a Admin API envia a chave de serviço explicitamente; era o que impedia o cadastro de usuário sem e-mail de gravar o perfil ("Usuário criado no login, mas falhou ao gravar o perfil"); 2. O cliente de serviço passou a ter `storageKey` próprio, `persistSession: false` e Authorization fixo na chave de serviço, o que também corrige silenciosamente as demais operações administrativas que usam esse cliente; 3. O rollback do cadastro passou a apagar também a linha criada pelo trigger `handle_new_user` em `core_perfis` — apagar o usuário do Auth não apaga o perfil, e cada tentativa falha deixava um perfil sem dono no diretório.',
  },
  {
    data: '2026-09-05',
    resumo: 'Administração — setor Portaria e senha provisória padrão (`sectors.ts`, `core_setores`, `NovoUsuarioSemEmailModal.tsx`, `diretrizes.ts`): 1. Criado o setor "Portaria" (id 19), que já tinha módulo próprio no sistema mas não existia como setor — quem trabalha lá era cadastrado em "Segurança" ou ficava sem setor, e é o setor que decide o que aparece na tela inicial, quem aprova o quê e para onde vai a notificação; cadastrado sem helpdesk, porque a Portaria preenche os próprios formulários em vez de receber chamados; 2. A senha provisória do cadastro de usuário sem e-mail passou a vir preenchida com `ten123`, fácil de ditar por telefone e digitar no celular em campo; o botão ao lado alterna entre a padrão e uma senha aleatória, e o campo continua editável. A senha vale só até o primeiro login, que já obriga a troca.',
  },
  {
    data: '2026-09-05',
    resumo: 'Administração > Usuários — cadastro de acesso para quem não tem e-mail (`NovoUsuarioSemEmailModal.tsx`, `loginSemEmail.ts`, `loginSemEmail.test.ts`, `AdminPanel.tsx`, `Login.tsx`, `localDb.ts`, `core_perfis.login_sem_email`, `diretrizes.ts`): 1. Novo botão "Novo usuário" no Diretório de Usuários, para o administrador criar acesso a quem não tem caixa corporativa e por isso não consegue usar o auto-cadastro; 2. Identificador no padrão `nome.sobrenome`, sugerido a partir do nome completo (primeiro nome + último sobrenome, ignorando partículas como "da"/"dos", sem acento) e editável para desempatar homônimos; 3. Como o Supabase Auth só autentica por e-mail, o identificador vira `nome.sobrenome@sisten.local` — domínio não roteável, que nunca colide com caixa real e não envia nada; o usuário digita apenas o identificador na tela de login, que passou a aceitar e-mail ou usuário; 4. Senha provisória gerada sem caracteres ambíguos (O/0, l/1), com botões de regerar e copiar credenciais, e o usuário nasce com `must_change_password`, caindo no popup bloqueante de troca de senha no primeiro login; 5. A tela de cadastro define papel, cargo e setor, e ao salvar abre direto a tela de permissões por módulo — criar o acesso sem liberar módulo deixaria a pessoa presa na tela inicial; 6. Nova coluna `core_perfis.login_sem_email` e selo "SEM E-MAIL" na tabela de usuários; o "Esqueci minha senha" recusa identificador sem e-mail e orienta procurar o administrador, em vez de fingir que enviou um link; 7. Falha ao gravar o perfil desfaz o usuário recém-criado no Auth, para não sobrar acesso órfão sem perfil.',
  },
  {
    data: '2026-09-05',
    resumo: 'Suprimentos > Histórico de Cotações — busca por palavras-chave (`cotacoesHistoricoApi.ts`, `HistoricoCotacoes.tsx`, `cotacoesHistoricoBusca.test.ts`, `busca_norm`, `diretrizes.ts`): 1. A busca deixou de exigir o trecho contíguo e passou a exigir todas as palavras digitadas, em qualquer ordem — "cabo flexivel 2,5" agora acha "CABO PP 2,5MM FLEXÍVEL 750V"; 2. Acento e pontuação deixaram de atrapalhar: nova coluna gerada `busca_norm` nas tabelas de itens e de propostas, com a mesma normalização usada no casamento de vínculos (`f_norm_cotacao`) e índice trigrama próprio, então "oculos" acha "ÓCULOS"; 3. A coluna cobre descrição, marca, código do fornecedor, material SAP, NCM e unidade nos itens; fornecedor, CNPJ, número da proposta, vendedor, arquivo e cidade/UF nas propostas; 4. Expressão entre "aspas" continua valendo como frase exata; 5. Chips abaixo do campo mostram quais palavras estão filtrando; 6. O benchmark de mercado passou a usar o mesmo critério, para não sumir nas buscas de duas ou três palavras.',
  },
  {
    data: '2026-09-05',
    resumo: 'Suprimentos > Vínculos de Cotação — casamento com as requisições (ME5A) (`casar_cotacao_requisicoes`, `CotacaoVinculos.tsx`, `cotacaoVinculosApi.ts`, `diretrizes.ts`): 1. Nova fonte de evidência para os itens que nenhum pedido explicava: as RMs de 2026 (`sap_me5a_rc`, 2.652 linhas, 2.419 com material), que já trazem o código SAP escolhido pelo requisitante; 2. Pontuação própria — texto 0,70, quantidade 0,20 e proximidade da data 0,10, sem preço porque a RM não tem preço nem fornecedor; a régua do automático sobe (texto ≥ 0,75, material sem concorrente próximo e RM não eliminada) justamente porque falta o sinal mais forte; 3. Botão "Casar com RMs" na página de vínculos, evidência da RM (requisição, item, RI, requisitante e quantidade) no cartão de curadoria e rodada do tipo "RMs" no histórico; 4. A rodada de RM só substitui uma sugestão existente quando pontua mais que ela — pedido casado com preço batendo continua sendo evidência melhor; 5. Carga executada: os itens sem candidato caíram de 413 para 273, com 14 vínculos automáticos e 214 sugestões novas vindas da ME5A.',
  },
  {
    data: '2026-09-05',
    resumo: 'Ajuda & Onboarding > Tours de Preenchimento nos Formulários e Modais Operacionais (`SsmaRidForm.tsx`, `RhAseHoraExtra.tsx`, `LogisticaExpedicao.tsx`, `TramoCard.tsx`, `PortariaPassagemPlantao.tsx`, `PortariaRelatorio.tsx`, `PortariaTransportes.tsx`, `PortariaEquipamentos.tsx`, `PortariaCarretas.tsx`, `PortariaBriefing.tsx`, `TourRegistryContext.tsx`, `diretrizes.ts`): 1. Implementada segunda camada de tours guiados direcionada especificamente para as telas e modais de preenchimento e cadastro de todos os formulários operacionais do SISTEN (RID SSMA FRM.SSMA-0001, ASE de Horas Extras FRM.RHU-0007, Expedição de Tramos LOG-EXP-001, Passagem de Plantão FRM.SGP-0010, Nova Ocorrência FRM.SGP-0010, Registro de Transportes FRM.SGP-0009, Entrada/Devolução de Equipamentos FRM.SGP-0011, Entrada de Carretas de Chapas FRM.SGP-0020 e Lista de Presença do Briefing FRM.SGP-0013); 2. Inserido botão dedicado "Dicas de Preenchimento" com ícone de ajuda nos cabeçalhos das telas e modais de inserção de dados, permitindo acionamento imediato com um clique; 3. Suporte no TourRegistryContext a tours condicionais com pilha LIFO automática quando modais ou formulários de edição são abertos, permitindo que o botão flutuante de ajuda aponte diretamente para o modal ativo; 4. Marcação de elementos de dados com seletores data-tour específicos (identificação, dados gerais, lote de colaboradores, itens conferidos, assinaturas digitais touch/mouse e ações de gravação/envio); 5. Padronização dos 3 passos universais de suporte e telemetria.',
  },
  {
    data: '2026-09-05',
    resumo: 'Ajuda & Onboarding > Tours Guiados Interativos das Principais Páginas (`Dashboard.tsx`, `Materials.tsx`, `SolicitacoesCentral.tsx`, `Formularios.tsx`, `Aprovacoes.tsx`, `Compras.tsx`, `diretrizes.ts`): 1. Implementados tours interativos passo a passo com foco visual (`TourSpotlight`) nas 6 principais telas do SISTEN: Início/Dashboard, Catálogo de Materiais SAP, Central de Solicitações, Hub de Formulários, Painel de Aprovações de Compras e Central de Compras (Suprimentos); 2. Integração com o botão flutuante global de ajuda (`FeedbackButton`), permitindo que qualquer usuário acione a opção "Tour guiado desta página" a qualquer momento; 3. Destaque direcionado aos elementos-chave de cada tela via seletores `data-tour`, com cards informativos, badges de contexto, navegação anterior/próximo e passos finais para Reportar Erro e Enviar Sugestão.',
  },
  {
    data: '2026-09-05',
    resumo: 'Suprimentos > Histórico de Cotações — vínculo SAP na consulta e códigos genéricos (`HistoricoCotacoes.tsx`, `cotacoesHistoricoApi.ts`, `CotacaoVinculos.tsx`, `cotacaoVinculosApi.ts`, `sup_materiais_genericos`, `vw_cotacao_preco_por_material`, `diretrizes.ts`): 1. Nova coluna "Material SAP" na tabela de itens cotados, com código, descrição do catálogo e o selo de código genérico; clicar no código fixa o material e transforma a consulta no histórico de preço daquele item, juntando as descrições diferentes que cada fornecedor usou; 2. Novo filtro "Vínculo SAP" (todos, somente vinculados, sem vínculo, somente códigos genéricos) e busca textual que passa a alcançar também o código do material; 3. Benchmark de preços por código SAP além do benchmark por texto, listando a descrição de cada cotação; 4. Suporte ao processo de código genérico da empresa (um código SAP usado para vários produtos, como notebook): nova tabela `sup_materiais_genericos`, marcação e desmarcação direto na tabela do histórico por quem gere cotações, aviso no benchmark quando o código é genérico ou tem várias descrições distintas, e selo + filtro "incluir códigos genéricos" (desligado por padrão) na auditoria Cotação × Pedido, para que "preço acima do cotado" num código genérico não seja lido como compra ruim; 5. Exportação Excel do histórico passa a trazer Material SAP, Descrição SAP e a marca de código genérico.',
  },
  {
    data: '2026-09-05',
    resumo: 'Suprimentos > Vínculos & Auditoria de Cotações (`CotacaoVinculos.tsx`, `cotacaoVinculosApi.ts`, `PromptsIaSection.tsx`, `iaPromptsApi.ts`, `ApiManagement.tsx`, `vincular-cotacao-ia` (Edge Function), `pages.ts`, `App.tsx`, `diretrizes.ts`): 1. Nova página `/suprimentos/cotacoes/vinculos` que liga cada item cotado ao código e à descrição do material SAP, usando os pedidos já colocados (`sap_zl0132_po`, de 2026 em diante) como evidência; 2. Processo repetível `casar_cotacao_pedidos`: pontua cada candidato por preço unitário (0,45), similaridade de descrição (0,35), quantidade (0,10), proximidade da data (0,10) e RI igual (bônus 0,25) — preço praticamente idêntico com descrição compatível grava o vínculo sozinho (`auto`), o resto vai para a fila de curadoria, e vínculo confirmado ou rejeitado por gente nunca é recalculado nas rodadas seguintes; 3. Carga inicial sobre as 413 propostas da base: 601 itens analisados, 18 vínculos automáticos, 170 sugestões e 413 itens sem pedido correspondente; 4. Análise por IA (`vincular-cotacao-ia`) para os itens sem candidato: o banco peneira o catálogo de 452 mil materiais por trigrama e a IA só escolhe entre os candidatos, com código inexistente sendo descartado na gravação; 5. Toda confirmação alimenta `sup_cotacao_descricao_map`, a memória que faz `sugerir_vinculos_cotacao` já propor o vínculo na próxima cotação do mesmo fornecedor (as duas passaram a usar a mesma normalização, `f_norm_cotacao`); 6. Aba "Cotação × Pedido" (`vw_cotacao_pedido_auditoria`) apontando preço acima do cotado, fornecedor diferente do de menor preço e quantidade divergente, com o custo em R$ da escolha; 7. Nova seção "Prompts de IA" em Gestão de APIs (`ops_ia_prompts`): o prompt e o modelo passam a ser editáveis pelo administrador, com versionamento a cada gravação e sem redeploy da Edge Function, e o consumo de tokens/custo aparece no painel de uso.',
  },
  {
    data: '2026-09-05',
    resumo: 'Suprimentos > Histórico de Cotações & Inteligência de Preços (`HistoricoCotacoes.tsx`, `CotacaoHistoricoDetalhesModal.tsx`, `cotacoesHistoricoApi.ts`, `ProcessosList.tsx`, `AnaliseCotacoes.tsx`, `pages.ts`, `App.tsx`, `diretrizes.ts`): 1. Criada a página dedicada de Histórico e Inteligência de Cotações em `/suprimentos/cotacoes/historico`, com acesso pelo novo botão "Histórico de cotações" no cabeçalho de processos e pelo menu lateral de Suprimentos; 2. Dashboard analítico com KPIs de topo (itens cotados, propostas, fornecedores únicos e volume financeiro cotado em R$); 3. Painel dinâmico de benchmark de preços com menor, médio e maior valor unitário, dispersão percentual e indicador de estabilidade por produto pesquisado; 4. Filtros instantâneos por fornecedor, modalidade de frete (CIF/FOB) e ordenação dinâmica com atualização em tempo real; 5. Modal rico de inspeção da proposta comercial com dados cadastrais do fornecedor, contatos do vendedor, condições comerciais e grade detalhada de itens com tributos (ICMS, PIS, COFINS); 6. Exportação completa para planilha Excel e carga da base histórica de cotações (411 propostas e 554 itens catalogados).',
  },
  {
    data: '2026-09-09',
    resumo: 'Almoxarifado > Abrir RM / Numeração de Itens no Padrão SAP (* 10) (`almoxarifadoRm.ts`, `AbrirRm.tsx`, `almoxarifadoRm.test.ts`, `diretrizes.ts`): 1. Padronizado o número do item na exportação da planilha de abertura de RM para seguir a convenção padrão do SAP (incremento de 10: item 1 = 10, item 2 = 20, item 3 = 30...); 2. Atualizado o texto de cabeçalho da RM (`Texto Cabeçalho (Justificativa)`) para referenciar as observações com o respectivo item SAP (ex: `-Item 10 [OBS]; -Item 20 [OBS];`); 3. Atualizada a exibição da coluna "Item" na tabela expandida de itens de cada solicitação e no modal de pré-visualização para refletir consistentemente os números 10, 20, 30...; 4. Suíte de testes unitários atualizada e validada.',
  },
  {
    data: '2026-09-09',
    resumo: 'Suprimentos > Frete Bahia Sul / Inclusão de GRIS (0,5%) e Correção de Divergência Contratual (`bahiasul.ts`, `FreteEstimator.tsx`, `BahiaSulAnalyticsPanel.tsx`, `localDb.ts`, `types.ts`, `bahiasul.test.ts`): 1. Incluído o componente contratual de GRIS (Gerenciamento de Risco, 0,5% sobre o valor da mercadoria conforme seção Generalidades da Bahia Sul) no motor de cálculo `calcularFreteContratual`, no simulador e na memória discriminada de custos; 2. Corrigida a divergência em CTes onde o frete cobrado era erroneamente apontado com sobrepreço pela falta do GRIS (ex: CTe nº 00033095 de R$ 195,87 que apresentava +R$ 27,38 de falso sobrepreço e agora calcula exatos R$ 195,87 ficando 100% Conforme); 3. Aplicado arredondamento monetário de duas casas decimais por componente antes da composição da base de cálculo do ICMS por dentro (padrão fiscal SEFAZ); 4. Adicionado o card de GRIS na memória decomposta do modal de detalhes do CTe, no resumo copiado e na exportação Excel.',
  },
  {
    data: '2026-09-05',
    resumo: 'Suprimentos > Módulo de Cotações / Puxar Todos os Dados & Carregamento de Propostas Já Extraídas com IA (`ArquivoJaConvertidoModal.tsx`, `ImportarPropostasPanel.tsx`, `AnaliseCotacoes.tsx`, `cotacoes.ts`, `cotacoesApi.ts`, `diretrizes.ts`): 1. Adicionado o botão "Puxar todos os dados" no rodapé do modal de arquivos já convertidos (`ArquivoJaConvertidoModal`), permitindo importar em lote todos os documentos já processados para a fila de cotação sem necessidade de acionar individualmente cada card; 2. Integrada detecção automática de propostas já extraídas anteriormente com IA (`buscarPropostasPorNomeArquivo`), exibindo badge temático e botão direto "Carregar" nos cards e "Carregar propostas (N)" no rodapé para carregar os dados completos das cotações no rascunho de análise sem novo consumo de IA ou tokens; 3. Implementado diálogo amigável na extração de cotações para propostas já existentes no processo, permitindo carregar os dados instantaneamente ou forçar nova extração; 4. Padronizado o código do processo de cotação para o formato oficial do SISTEN `COT-DDMMYY-INDICE` (ex: `COT-050926-01`).',
  },
  {
    data: '2026-09-04',
    resumo: 'Solicitações > Aprovações de Compras para Gestores (`Aprovacoes.tsx`, `pages.ts`, `App.tsx`, `Dashboard.tsx`, `diretrizes.ts`): 1. Criada a página dedicada e oficial de Aprovações de Compras para Gestores em `/solicitacoes/aprovacoes`, acessível pelo menu lateral sob SOLICITAÇÕES para gestores, administradores, coordenadores e usuários com setores em `aprovador_setores`; 2. Cockpit executivo Master-Detail de alta produtividade com KPIs de topo (total pendente, valor em análise em R$, solicitações críticas/urgentes e decisões do mês); 3. Triagem por abas de status (Pendentes, Aprovadas, Em Revisão, Rejeitadas, Todas), filtros de busca textual, setor solicitante, criticidade e faixa de valor; 4. Inspeção profunda com justificativa, itens com chips de sinais do catálogo SAP (alerta de saldo em estoque no almoxarifado e RMs abertas), anexos e histórico de pareceres; 5. Suporte a decisão ágil individual (Aprovar, Devolver p/ Revisão, Rejeitar), alteração de decisão prévia e aprovação em lote para múltiplas requisições selecionadas; 6. Exportação direta para PDF oficial executivo FRM.SUP-0001 e planilha Excel.',
  },
  {
    data: '2026-09-04',
    resumo: 'Suprimentos > Central de Compras e Rastreio / Correcao da Avaliacao de Entrega Parcial (`entregaParcial.ts`, `Compras.tsx`, `entregaParcial.test.ts`): 1. Corrigida a funcao `avaliarEntregaParcial` na visao por pedido (`ri_po`), avaliando a quantidade do pedido (`qtd_po`) e o fornecido deste pedido (`qtd_fornecida_po`), em vez de comparar cegamente com a quantidade original da RM; 2. Eliminado falso positivo de badge "PARCIAL 50%" em pedidos de 1 UN que ja foram 100% entregues com MIGO mas cuja RM solicitava quantidade maior (ex: RM encerrada no SAP com compra menor); 3. Mantida a comparacao consolidada com a RM apenas para registros agregados sem `qtd_po`; 4. Atualizada a suite de testes unitarios `entregaParcial.test.ts` com cobertura para pedidos 100% concluidos com RM maior e entregas parciais reais de PO.',
  },
  {
    data: '2026-09-04',
    resumo: 'Regras do App / Compressao de imagem e codigo de formulario (`CLAUDE.md`, `imageCompression.ts`, `codigosFormulario.ts`, `expedicaoApi.ts`, `ssmaApi.ts`, `diretrizes.ts`): 1. Formalizadas duas regras obrigatorias para todo modulo, novo ou existente: toda foto ou captura de camera deve ser comprimida antes do upload, e todo formulario deve identificar seus registros no padrao `MODULO-DDMMYY-INDICE`; 2. Criada a funcao unica `comprimirImagemUpload` em `imageCompression.ts` (1600px no maior lado, JPEG 0,82, com retorno do original quando comprimir nao compensa) e eliminadas as duas implementacoes duplicadas que existiam em `expedicaoApi.ts` e `ssmaApi.ts`; 3. Criado `src/lib/codigosFormulario.ts` com `gerarCodigoFormulario`, `proximoIndiceCodigo` e `formatarDataDDMMYY` (imune a deslocamento de fuso), assumindo a implementacao antes hospedada no modulo de SSMA, que passa a delegar; 4. Regras documentadas em `CLAUDE.md` na raiz do repositorio e nesta pagina de Diretrizes; 5. Nova suite de testes `codigosFormulario.test.ts`.',
  },
  {
    data: '2026-09-04',
    resumo: 'Formulários > Módulo SSMA / Fotos do Antes e Depois no RID (`SsmaRidForm.tsx`, `SsmaRidDetalhesModal.tsx`, `ssmaApi.ts`, `types.ts`, `ssmaRidFotos.test.ts`): 1. Adicionado suporte completo para tirar foto na hora (câmera traseira nativa) ou anexar imagens da galeria separadas para o ANTES (desvio observado) e para o DEPOIS (situação corrigida/ação imediata); 2. Na interface do formulário RID, a seção de evidências fotográficas conta agora com duas zonas organizadas em cards dedicados com badges temáticos, botões de disparo de câmera e galeria, e miniaturas com botão de exclusão e alternador rápido entre Antes e Depois com 1 clique; 3. Persistência estruturada com metadado tipo (\'antes\' | \'depois\') no JSONB e bucket ssma-desvios, mantendo total retrocompatibilidade com registros legados; 4. Modal de detalhes do RID atualizado para agrupar e exibir separadamente as fotos do Antes e do Depois com ampliação em tela cheia; 5. Criada nova suíte de testes unitários automatizados cobrindo a segregação e manipulação das fotos.',
  },
  {
    data: '2026-09-04',
    resumo: 'Facilities > Cadastros / Correção da Reordenação de Serviços (`FacilitiesServicos.tsx`, `facilitiesApi.ts`, `facilitiesApi.test.ts`): 1. Corrigido problema nas setas de subir e descer onde trocas consecutivas de ordem causavam colisão de índices duplicados e congelamento visual da lista; 2. Implementada reordenação com atualização otimista imediata na UI (0ms de latência percebida) e persistência assíncrona em lote (`salvarOrdenacaoServicosFacilities`); 3. Nova função pura `calcularNovaOrdenacao` que elimina colisões, normaliza os índices sequenciais e preserva a regra de negócio do serviço "Outro" no fim da lista (ordem 99); 4. Adicionado bloqueio de concorrência (`reordenandoId`) com indicador de carregamento nas setas para evitar cliques duplos durante a sincronização com o banco de dados; 5. Criada suíte de testes unitários automatizados cobrindo todos os cenários de reordenação.',
  },
  {
    data: '2026-09-04',
    resumo: 'Suprimentos > Frete Bahia Sul / Coluna de Frete Calculado e Auditoria de Divergências (`FreteEstimator.tsx`, `BahiaSulAnalyticsPanel.tsx`, `bahiasul.ts`, `types.ts`): 1. Implementada nova coluna "Frete Calculado" na tabela de acompanhamento de fretes da Bahia Sul, calculando automaticamente o valor contratual de cada CTe com base nas regras do simulador (peso tarifado como maior entre real e cubado, alíquotas de Ad Valorem e ICMS ajustadas para escala percentual/decimal, pedágio fracionado e taxas contratuais CAT/ITR/TAS/Redespacho); 2. Alertas visuais e badges de auditoria para identificação imediata de Sobrepreço (vermelho), Valores Conformes (verde), Desconto/Abaixo da Tabela (azul) e Rotas Não Localizadas (cinza); 3. Novo painel superior de Auditoria de Frete com total contratual acumulado e saldo de divergência líquida; 4. Filtro rápido por status de auditoria e seção completa de decomposição de memória de cálculo no modal de detalhes da CTe; 5. Inclusão das colunas de auditoria na exportação Excel.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários > Subpermissões SSMA e RH/ASE (`pages.ts`, `PageAccessModal.tsx`, `BulkPageAccessModal.tsx`, `SsmaRidDetalhesModal.tsx`, `SsmaRidView.tsx`): 1. Permissões de SSMA / RID: todos os usuários podem visualizar todos os registros de desvios RID cadastrados no sistema, porém a edição (alteração de parecer, status, setor, etc.) e exclusão é restrita exclusivamente ao usuário que criou o registro (`criado_por === user.id` ou matrícula equivalente em legados), a menos que seja administrador ou possua a subpermissão explícita `ssma_rid_editar_todas` configurada no painel administrativo; 2. Modal de detalhes do RID com modo somente leitura intuitivo para registros de terceiros e selo "Meu Registro" na listagem; 3. Formulário de ASE (RH): configurado para exibição restrita por padrão aos papéis de `admin` e `gestor` (`canAccessFormGroup`), ocultando o cartão do módulo RH na listagem de formulários e bloqueando a rota direta para usuários comuns sem liberação prévia.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários > Módulo SSMA / Padronização de Códigos de Registro (`ssmaApi.ts`, `SsmaRidForm.tsx`): Padronizado como regra obrigatória para todos os formulários RID criados o código no formato `RID-DDMMYY-indice` (ex: `RID-030926-01`), onde `DDMMYY` representa o dia, mês e os 2 últimos dígitos do ano da data de registro, e o índice é um contador sequencial reiniciado a cada mês (`01`, `02`, etc.). Criadas as funções `formatarDataDDMMYY`, `gerarCodigoRegistroFormulario`, `gerarNumeroRegistroRid` e `obterProximoNumeroRegistroRid`, com consulta automática no Supabase para detecção do próximo índice livre no mês correspondente.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários > Módulo SSMA / Hub & Subpágina RID (`SsmaHub.tsx`, `SsmaRidView.tsx`, `SsmaMetricsBar.tsx`, `SsmaFormEditorModal.tsx`, `App.tsx`): 1. Corrigido erro ao clicar em "Editar Formulário" (o componente ConfirmDialog renderizava incondicionalmente bloqueando a tela com alerta vazio; ajustado para render condicional com props em português); 2. Reestruturado o Módulo SSMA no padrão da Portaria: a rota `/formularios/ssma` agora é o Hub Departamental de SSMA apresentando barra de métricas globais e grid de formulários da área (RID ativo e formulários futuros como Inspeção 5S, Quase Acidente, Auditoria EPI, PT/APR e CPI em homologação); 3. O RID passa a residir em sua subpágina dedicada (`SsmaRidView.tsx`, rotas `/formularios/ssma-rid` e `/formularios/ssma/rid`), contando com botão de retorno ("Voltar para Módulo SSMA"), indicadores, formulário rápido e histórico.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários > Módulo SSMA / Editor de Formulário RID (`ssma_form_config`, `SsmaFormEditorModal.tsx`, `SsmaHub.tsx`, `SsmaRidForm.tsx`, `ssmaApi.ts`): 1. Criado o botão "Editar Formulário" visível exclusivamente para administradores (`admin`) no topo do Hub e no cabeçalho do formulário RID; 2. Modal interativo com abas para customização completa de enunciados das 16 perguntas, subtítulos orientativos, obrigatoriedade e visibilidade ativa/oculta; 3. Gestão dinâmica do rol de opções de respostas para Áreas/Locais do Desvio, Comportamentos Inseguros (P15), Condições Inseguras (P16), Responsáveis de SSMA (P12) e Empresas (P6), com adição rápida, busca em tempo real, edição inline, exclusão e ordenação alfabética (A-Z) com um clique; 4. Persistência dos ajustes na tabela `ssma_form_config` no Supabase com fallback resiliente para padrões de fábrica e ação de restauração.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários > Módulo SSMA / RID (`ssma_rid_desvios`, `ssmaApi.ts`, `SsmaRidForm.tsx`, `SsmaRidDetalhesModal.tsx`, `SsmaHub.tsx`): 1. Criado o módulo operacional de SSMA e o formulário RID (Registro de Identificação de Desvio) no SISTEN; 2. Integração inteligente com `rh_pessoas` para busca por nome/matrícula com alternador para digitação livre ("Outro"); 3. Ergonomia mobile-first com botões interativos para respostas binárias (Sim/Não/NA), seleção de empresa (TEN/Contratada) e classificação de riscos por chips; 4. Suporte a captura direta com câmera do celular (`capture="environment"`) e anexo de fotos com compressão automática via canvas; 5. Painel Hub com métricas em tempo real, abas de Novo RID e Histórico, filtros por setor/status/período, exportação CSV e soft-delete auditável.',
  },
  {
    data: '2026-09-03',
    resumo: 'Suprimentos > Central de Compras / Sem MIGO (`DiligenciamentoSemMigoTable.tsx`, `CobrancaPoModal.tsx`, `cobrancaPoEmail.ts`): Criado o botão "Cobrar" na tabela desktop e nos cartões mobile para itens sem MIGO. Abre janela modal que busca automaticamente os e-mails do fornecedor no cadastro (`localDb` / `sup_fornecedores_contatos`) ou abre em branco caso não existam, preenche o título como "Atualização do PO-[numero do PO]" e monta mensagem cordial com dados do PO, itens e previsão de entrega, com opções de copiar o conteúdo para a área de transferência ou disparar via Outlook.',
  },
  {
    data: '2026-09-03',
    resumo: 'Solicitações (`RequestDetailPanel.tsx`, `solicitacoes.ts`, `localDb.ts`): 1. Registrado log completo de Aprovação, Devolução e Cancelamento no histórico de status (`core_solicitacoes_historico_status` e auditoria no Supabase); 2. Opção para o aprovador editar/alterar sua decisão a qualquer momento através do botão "Alterar decisão" e card de decisão vigente, com justificativa obrigatória e registro de auditoria no histórico; 3. Ação de Cancelamento de solicitação com exigência de motivo para solicitante e aprovador/admin; 4. Aba "Histórico" enriquecida com marcadores visuais, badges coloridos, ícones representativos por tipo de ação e destaque para pareceres e justificativas.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários > RH / ASE Hora Extra (`RhAseHoraExtra.tsx`, `rhApi.ts`): Implementados controles de preenchimento em lote no cabeçalho da lista de colaboradores (desktop e mobile). Permite marcar/desmarcar Transporte e Refeição para todos com 1 clique, e definir horários de Entrada, Saída e Intervalo preenchendo todos os colaboradores simultaneamente com recálculo automático de horas.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários > RH / ASE Hora Extra (`RhAseHoraExtra.tsx`, `rhApi.ts`): Adicionada inclusão automática em lote de todos os colaboradores operacionais da Produção (97 colaboradores da fábrica) ao selecionar o setor "PRODUÇÃO" no formulário de ASE, com botão dedicado para recarregar quando necessário. O botão de exclusão foi reposicionado para a primeira coluna da tabela (com exclusão instantânea para linhas sem horários preenchidos), acelerando a triagem de quem participará do expediente.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários Operacionais > Exclusão Lógica e Permissões (`RhAseHoraExtra.tsx`, `LogisticaExpedicao.tsx`, `PortariaPassagemPlantao.tsx`, `PortariaRelatorio.tsx`, `ExcluidosControls.tsx`, `softDelete.ts`): 1. Permitida a exclusão de lançamentos de formulários tanto para Administradores quanto para o usuário que criou o registro (via `podeEditarFormulario`); 2. Exclusão 100% lógica (soft delete) persistindo `excluido_em` e `excluido_por` no Supabase sem remover os dados físicos; 3. Adicionados botões de exclusão direta por lixeira nos cartões das listagens com diálogo de confirmação; 4. Adicionado alternador "Mostrar excluídos" exclusivo para administradores com selo de data de exclusão e botão de restauração imediata; 5. Na ASE, remoção do bloqueio de exclusão em status ENVIADO para correções operacionais.',
  },
  {
    data: '2026-09-03',
    resumo: 'Formulários > RH / ASE Hora Extra (`RhAseHoraExtra.tsx`, `exportAseHoraExtraPdf.ts`): Atualizado o rótulo do campo de data para "Data do Expediente" (formulário, e-mail e relatórios PDF/Excel) e aprimorada a visibilidade e ergonomia do botão Voltar com visualização destacada, micro-interação no ícone e inclusão de botão Voltar na barra fixa de ações inferior.',
  },
  {
    data: '2026-09-03',
    resumo: 'Suprimentos > Pendências de Processamento (`PendenciasProcessamento.tsx`, `PendenciasProcessamentoAnalise.tsx`): Adicionado filtro multi-select de Comprador nas abas Fila e Análise, permitindo filtrar chamados e notas pelo comprador responsável com totalizadores e gráficos reativos.',
  },
  {
    data: '2026-09-02',
    resumo: 'Admin > Cadastros Gerais > aba "Suprimentos — Lead Time de Entregas" (`CadastrosAdmin.tsx`, `data/prazosEntregaPadrao.ts`, `diligenciamentoApi.ts`, `sup_prazos_transporte`): Nova aba para cadastrar/editar o lead time de entrega por UF de origem (previsão = data de remessa + N dias corridos). Semeado com SP +8, MG +6, PE +4, BA +2 e por região Sudeste +8 / Sul +10 / Norte +10 / Centro-Oeste +10 / demais do Nordeste +4; inclui prazo padrão global, adicionar UF, botão "Preencher UFs faltantes" e edição/remoção linha a linha. Reaproveita a tabela usada no Diligenciamento (transportadora vazia = padrão da UF).',
  },
  {
    data: '2026-09-02',
    resumo: 'Painel Admin > Gestão de Setores da ASE (`rhApi.ts`, `AdminPanel.tsx`, `RhAseHoraExtra.tsx`, `rh_setores`): Adicionada sub-aba dedicada a "Setores da ASE / RH" na aba Setores do painel administrativo, permitindo adicionar novos setores, editar nome e status, inativar/reativar com 1 clique e excluir com validação de vínculo histórico em solicitações de ASE. No formulário de ASE, setores inativos são ocultados para novas seleções preservando o histórico existente.',
  },
  {
    data: '2026-09-02',
    resumo: 'Início & Notificações (`notificationRouting.ts`, `Dashboard.tsx`, `Header.tsx`, `SolicitacoesCentral.tsx`): Implementado roteamento inteligente e unificado para abertura da tela de destino ao clicar em qualquer notificação na página de Início e no Header. Suporta context_key, ID de solicitação (abrindo o modal correspondente), número de chamado (#1234567) e inferência de assuntos, tornando todos os itens interativos.',
  },
  {
    data: '2026-09-02',
    resumo: 'Logística - Expedição > Log de Envio de E-mail (`types.ts`, `expedicaoApi.ts`, `LogisticaExpedicao.tsx`, `expedicao_carregamentos`): Adicionadas colunas enviado_por, enviado_por_nome e historico_envios (JSONB), registrando quem disparou cada e-mail (aviso de chegada ou expedição final), data/hora, assunto e destinatários, com exibição de card detalhado no topo do formulário e quem enviou nos cards da lista.',
  },
  {
    data: '2026-09-02',
    resumo: 'Suprimentos > Pendências de Processamento (`types.ts`, `supPendenciasApi.ts`, `PendenciasProcessamento.tsx`, `RequestDetailsModal.tsx`): Implementado log de auditoria de ações completo (`historico_acoes` JSONB no Supabase), registrando cada baixa (com resolução) e reabertura com nome do usuário, data/hora e motivos, com visualização de timeline e histórico na tela.',
  },
  {
    data: '2026-09-02',
    resumo: 'Logística - Expedição > Campo CNH do Motorista (`types.ts`, `database.types.ts`, `TramoCard.tsx`, `LogisticaExpedicao.tsx`, `expedicaoEmail.ts`, `expedicao_tramos`): Adicionado campo de CNH após o nome do motorista no formulário de expedição com persistência no Supabase, badge indicativo no cabeçalho do tramo e integração aos e-mails automáticos.',
  },
  {
    data: '2026-09-02',
    resumo: 'Logística - Expedição > Opção "Escada / Plataforma" nos Tramos (`types.ts`, `TramoCard.tsx`, `expedicao_tramos`): Adicionada a opção "Escada / Plataforma" no dropdown de seleção de tramos do formulário de expedição e atualizada a restrição de verificação (check constraint) no banco de dados Supabase.',
  },
  {
    data: '2026-09-02',
    resumo: 'Administração, APIs & Cotações > Layout de Alçadas de Usuário, Conversão Dólar/Real e Ampliação da Tabela de Cotação (`UserEditGovernanceModal.tsx`, `format.ts`, `DataTable.tsx`, `PropostaItensGrid.tsx`, `apiUsageApi.ts`, `UsageAnalyticsSection.tsx`, `ImportarPropostasPanel.tsx`, `extrair-cotacao`): 1. Redesign completo da aba "Alçadas de Aprovação" no modal de governança de usuários (`UserEditGovernanceModal.tsx`), substituindo o dropdown flutuante estreito que cortava na borda por uma seleção ampla em grade com busca em tempo real, chips de setores selecionados com remoção direta, botões "Selecionar Todos"/"Limpar" e rodapé de ações fixo; 2. Conversão de custos de chamadas de IA e telemetria de USD para BRL multiplicando pela taxa fixa de 6, com novo formatador `formatCustoBrl` (2 a 4 casas decimais para micro-custos de tokens em R$); 3. Aumento do tamanho e altura mínima da tabela de itens da cotação (`minHeight="24rem"`) em `PropostaItensGrid`, com coluna e menu de Vínculo de RI expandidos e inteligentes.'
  },
  {
    data: '2026-09-01',
    resumo: 'Administração > Gestão de Usuários e Permissões por Módulo (`AdminPanel.tsx`, `UsersByModuleView.tsx`, `pages.ts`): 1. Implementado seletor de visualização na aba Usuários alternando entre "Visão por Colaborador" e "Visão por Módulo & Permissões"; 2. Nova visão por módulo centralizando a auditoria de acesso de todas as telas e recursos do SISTEN; 3. Exibição de estatísticas de acesso por página, identificação da origem da permissão (Admin Global, Papel Padrão, Override Manual) e ações rápidas inline de liberação/bloqueio com persistência no Supabase; 4. Restrição do módulo Facilities exclusivamente a Administradores e ao responsável Adriano.'
  },
  {
    data: '2026-09-01',
    resumo: 'Helpdesk & Atendimento > Redesign Modular, Relatórios e Avaliação CSAT (`Helpdesk.tsx`, `HelpdeskAtendimento.tsx`, `HelpdeskRelatorios.tsx`, `HelpdeskSatisfactionCard.tsx`, `helpdeskUtils.ts`): 1. Nova estrutura modular separando Atendimento Operacional Split-View e Relatórios Executivos; 2. Fila inteligente de chamados com contagem regressiva e alertas visuais de SLA por criticidade (Níveis 1 a 5); 3. Linha do tempo unificada com respostas ao solicitante, notas internas confidenciais TI/Suporte e respostas rápidas (Canned Responses); 4. Dashboard executivo com KPIs de MTTR real, SLA Compliance %, CSAT 1-5 estrelas, evolução temporal e exportação CSV; 5. Formato estruturado de avaliação de satisfação (CSAT) no fechamento de chamados com tags específicas para TI e Facilities (agilidade, solução eficaz, cordialidade, organização do local) e ação de reabertura rápida; 6. Filtro rigoroso de atendentes ativos na atribuição de chamados.'
  },
  {
    data: '2026-09-01',
    resumo: 'Administração & Autenticação > Padronização de Nomes em MAIÚSCULAS (`localDb.ts`, `Signup.tsx`, `ProfileView.tsx`, `UserEditGovernanceModal.tsx`, `core_perfis`): 1. Todos os cadastros e atualizações de usuários agora convertem e persistem obrigatoriamente o nome completo em letras maiúsculas (`UPPER`); 2. Campos de entrada de nome no Signup, Meu Perfil e Modal de Governança forçam exibição e digitação em maiúsculas; 3. Criada trigger no PostgreSQL do Supabase (`trg_core_perfis_upper_name_trigger`) garantindo que qualquer inserção/atualização mantenha os nomes normalizados em caixa alta; 4. Executado script de migração atualizando 100% dos usuários existentes no Supabase e no cache local para caixa alta.'
  },
  {
    data: '2026-09-01',
    resumo: 'Administração > Redesign Completo da Gestão de Usuários (`AdminPanel.tsx`, `UserEditGovernanceModal.tsx`): 1. Reformulação visual e ergonômica seguindo design enterprise contemporâneo com cartões executivos de métricas (KPIs de Total, Pendentes, Ativos e Admins); 2. Fila de Aprovações Pendentes em formato "Inbox de Cadastros" com avatares dinâmicos, resumo de cargo e setor solicitado, e aprovação/configuração rápida; 3. Barra unificada de filtros com chips de status (Todos, Ativos, Pendentes, Admins, Compradores, Gestores, Inativos), busca global em tempo real e seletor com contadores de colaboradores por setor; 4. Tabela de usuários refinada com avatares coloridos por hash, badges semânticos para cada papel (Role) e alçadas de aprovação, e menu de ações integrado; 5. Novo modal completo de governança e edição de usuário (`UserEditGovernanceModal`) centralizando dados cadastrais, cargo, setor corporativo, papel de acesso, grupo SAP, alçadas de aprovação e reset de senha.'
  },
  {
    data: '2026-09-01',
    resumo: 'Administração > Gestão de Usuários (`AdminPanel.tsx`, `localDb.ts`): 1. Exibição clara e formatada do nome do setor (com ícone e badge visual) tanto na lista de Perfis Ativos quanto na Fila de Aprovações Pendentes; 2. Edição rápida de setor inline por usuário (seletor dinâmico com confirmação e persistência direta no Supabase `core_perfis`); 3. Botão "Editar Setor" adicionado na coluna de ações da tabela de usuários; 4. Inclusão de campo de busca global (nome, e-mail, cargo, setor, grupo SAP) e filtro de visualização por setor corporativo.'
  },
  {
    data: '2026-08-31',
    resumo: 'Almoxarifado > Perfil de Consumo Semanal (`consumoSemanal.ts`, `ConsumoSemanal.tsx`, `ConsumoSemanalChart.tsx`): 1. Extensão automática da série temporal de consumo até a semana atual do calendário (mesmo sem saídas recentes registradas na MB51), garantindo visibilidade completa e sem omissão de semanas recentes; 2. Destaque visual da "Semana atual" com linha de referência dedicada no gráfico Recharts, indicação no tooltip e selo "Atual" na tabela de valores; 3. Inclusão de badge com a data dos dados da base ("Base com dados até DD/MM/AAAA") e metadados da última importação SAP MB51 (data/hora e nome do arquivo) no cabeçalho e descrição do gráfico para clareza sobre o frescor das informações.'
  },
  {
    data: '2026-08-31',
    resumo: 'Financeiro > Reconciliação de Pedidos (`vw_pedidos_conciliacao_pagamentos`, `vw_pedidos_conciliacao_detalhes`, `ReconciliacaoPedidos.tsx`): 1. Implementado o cruzamento automático de Pedidos de Compras (PO) com Notas Fiscais (MIRO) e liquidação no Contas a Pagar (FBL1N); 2. Resolução estrita 1:1 de materiais e deduplicação de partidas financeiras (eliminada multiplicação de linhas por movimentações de estoque); 3. Classificação consolidada por pedido (Totalmente Pago, Parcialmente Pago, Em Aberto); 4. Tabela expansível com detalhamento individual por NF/fatura (vencimento, compensação, status); 5. KPIs consolidados e exportação em Excel (.xlsx).'
  },
  {
    data: '2026-08-31',
    resumo: 'Contas a Pagar & Gráficos (`ChartCard.tsx`, `ContasPagarAnalise.tsx`, `MultiSelectFilter.tsx`, `index.css`): 1. Gráficos com muitos dados agora iniciam automaticamente com o scroll à direita exibindo as semanas/meses mais recentes; 2. Filtro de Fornecedor transformado em seleção múltipla com dropdown pesquisável (`MultiSelectFilter`), checkboxes, contador e suporte à busca por razão social e código SAP; 3. Scrollbar customizada, elegante e visível (`custom-scrollbar`); 4. Removido seletor redundante de empresas.'
  },
  {
    data: '2026-08-30',
    resumo: 'Portaria > Livro de Ocorrências & Briefing de Segurança: 1. Integração da Saída de Colaboradores com `rh_pessoas` (busca inteligente por nome ou matrícula e preenchimento automático de cargo/empresa/matrícula); 2. Validação estrita de 30 dias de validade do Briefing de Segurança com cálculo de data de realização e dias restantes/expirados em tela; 3. Multi-seleção de sessões e exportação em PDF Consolidado com renderização real das assinaturas digitais colhidas; 4. Compressão automática de fotos de câmera/galeria com anexo dedicado nos PDFs dos formulários operacionais.'
  },
  {
    data: '2026-08-30',
    resumo: 'Portaria > Cadastro de Vigilantes (`port_vigilantes`): 1. Atualização completa da base de vigilantes com a equipe oficial (Cassio Bruno, Diego Alves, Douglas da Rocha, Edinei Rodrigues, Eduardo Inacio, Evandro Rocha, Osmario Cardoso, Rafael Messias, Ricardo Andre, Simone Pedreira); 2. Inclusão e suporte a colunas `data_admissao` e `data_nascimento` no banco e na interface administrativa (`/admin/cadastros`).'
  },
  {
    data: '2026-08-27',
    resumo: 'Notificações & Header (Roteamento Completo e Deep Links): 1. O clique nas notificações do Header agora redireciona com precisão para todas as telas correspondentes (`/admin/importacao-materiais`, `/admin/usuarios`, `/admin/feedback?id=...`, `/suprimentos/cadastros-sap?id=...`, `/solicitacoes/aprovacoes?id=...`, `/solicitacoes/minhas?id=...`, `/solicitacoes/todas?id=...`, `/rastreio?ri=...`, `/formularios/rh-ase-hora-extra?id=...`, `/formularios/logistica-expedicao?id=...`, etc.); 2. Implementado suporte a deep-link `?id=...` para abertura e seleção automática de solicitações e formulários.'
  },
  {
    data: '2026-08-27',
    resumo: 'RH > ASE - Hora Extra (Vínculo Automático com `rh_rotas` & Organização de Transporte): 1. Criação das Views `vw_rh_ase_itens` e `vw_rh_rotas_colaboradores` com junção inteligente e insensível a acentos pelo nome do colaborador; 2. Enriquecimento automático em tempo real de `rota_transporte`, `ponto_embarque_transporte`, `horario_embarque_transporte` e `contato_transporte` em `rhApi.ts`; 3. Relatório PDF Consolidado atualizado com colunas completas de transporte (Colaborador + Telefone/Contato, Rota + Ponto de Embarque, Setor/Turno, Horário HE e Protocolo); 4. Exportação Excel com colunas completas de transporte; 5. Envio de e-mail e interface web agora detalham ponto, rota e telefone de contato de cada passageiro.'
  },
  {
    data: '2026-08-27',
    resumo: 'RH > Transporte (Tabela `rh_rotas` & Cadastro de Pontos de Embarque): 1. Criação e migração da tabela `rh_rotas` no Supabase com suporte a RLS e indexação de colaboradores e rotas; 2. Carga inicial de 156 registros mapeando funcionários, pontos de embarque, horários, contatos e rotas ("Rota 01", "Rota 02", "Rota 03", "Rota 04" e "Rota Turno"); 3. Tipagem TypeScript `RhRota` em `types.ts` e métodos de API (`listarRhRotas`, `buscarRotaPorFuncionario`, `criarRhRota`, `atualizarRhRota`, `excluirRhRota`, `importarRhRotas`) em `rhApi.ts`.'
  },
  {
    data: '2026-08-27',
    resumo: 'RH > ASE - Hora Extra (Novo Padrão de Protocolo Inteligente ASE-DDMMAA-SETOR): 1. Criação das funções `gerarProtocoloAse`, `extrairSiglaSetor` e `formatarDataDDMMAA` em `rhApi.ts`; 2. Formato padronizado e intuitivo: prefixo `ASE-`, data no formato `DDMMAA` (ex: `270826`) e sigla limpa do setor (ex: `SUPR`, `ALMOX`, `MANUT`, `RH`, `PROD`, `PORT`, `SEG`), com sufixo sequencial automático (`-01`, `-02`) apenas se houver mais de uma ASE no mesmo dia para o mesmo setor; 3. Sincronização dinâmica no formulário durante o preenchimento/edição do rascunho conforme o setor e a data são selecionados.'
  },
  {
    data: '2026-08-27',
    resumo: 'RH > ASE - Hora Extra (Exportação Consolidada do Dia em PDF e Excel): 1. Implementação de exportação consolidada em PDF (`exportAseConsolidadoDiaPdf`) e Excel (.xlsx via `exportAseConsolidadoDiaExcel`) com todas as informações e ASEs de uma data de execução; 2. Relatórios estruturados com 4 seções/abas completas: Resumo Geral das Solicitações com Totais, Programação de Transporte do Dia (apenas colaboradores com transporte solicitado), Programação de Refeição do Dia (apenas colaboradores com refeição solicitada) e Relação Geral de Colaboradores; 3. Botões de ação direta "PDF Consolidado" e "Excel Consolidado" incorporados nos cabeçalhos de cada grupo de data na listagem principal e na barra de ação da tela de edição.'
  },
  {
    data: '2026-08-27',
    resumo: 'Admin > Usuários (Edição em Massa de Módulos de Acesso): 1. Implementação de seleção múltipla por checkboxes na tabela de perfis ativos em `/admin/usuarios`; 2. Barra de ações em massa com contador de selecionados, botão "Editar Acessos em Massa" e "Desmarcar todos"; 3. Novo componente `BulkPageAccessModal.tsx` permitindo aplicar regras granulares de acesso (Manter inalterado, Liberar, Bloquear ou Restaurar Padrão) para múltiplos usuários de uma só vez, com suporte a todas as páginas, subpermissões de formulários e controle de escopo ASE; 4. Método transacional `updateBulkPageAccess` em `localDb.ts` com sincronização automática no Supabase e auditoria de atividades.'
  },
  {
    data: '2026-08-27',
    resumo: 'RH > ASE - Hora Extra (Agrupamento por Datas & Permissão de Visibilidade): 1. Lista de solicitações de ASE reestruturada com agrupamento por datas de execução em ordem decrescente, exibindo cabeçalhos com dia da semana, total de solicitações, colaboradores e horas por data; 2. Campo de busca em tempo real com filtros por status e alternador de escopo; 3. Controle de permissão de visibilidade em Módulos de Acesso (`PageAccessModal.tsx`): administradores podem definir se o usuário visualiza apenas as próprias solicitações criadas ou tem permissão de visão global para todas as ASEs (`rh_ase_ver_todas`); 4. Remoção do item isolado e legado "Formulário ASE - Hora Extra (Legado)" da seção de RH no modal de módulos de acesso.'
  },
  {
    data: '2026-08-27',
    resumo: 'RH > ASE - Hora Extra & Disparo de E-mail (Outlook): 1. Integração do botão "Enviar" com disparo automático de e-mail formatado para `ase@ten.ind.br` (configurado dinamicamente na aba Destinatários de E-mail em `/admin/cadastros`) contendo resumo da ASE, listagem geral e seções exclusivas destacando os colaboradores selecionados para Transporte e Refeição; 2. Habilitação de modo de edição pós-envio ("Editar Solicitação") permitindo atualizar colaboradores, horários e observações mesmo após a ASE ter sido enviada; 3. Limpeza visual das colunas de Transporte e Refeição na tabela PDF com marcadores neutros.'
  },
  {
    data: '2026-08-27',
    resumo: 'Relatórios & Exportação PDF: padronização da logo corporativa nos cabeçalhos de todos os relatórios e formulários exportados em PDF (ASE - Hora Extra, Portaria, Cadastro SAP e Solicitações de Compra) utilizando a identidade visual oficial `logo-adm.png` com cache e dimensionamento proporcional automático.'
  },
  {
    data: '2026-08-27',
    resumo: 'RH & Calendário de Horas Extras (`rh_hora_extra`): carga e configuração da tabela de percentuais por dia no Supabase cobrindo os anos de 2025, 2026 e 2027 com as regras padrão da empresa (Segunda a Sexta: 60%, Sábado: 80%, Domingo e Feriados Nacionais: 100%). Inclusão de fallback automático por dia da semana no método `buscarPercentualHE` para preenchimento ágil no formulário ASE - Hora Extra (FRM.RHU-0007).'
  },
  {
    data: '2026-08-31',
    resumo: 'Logística - Expedição & Otimização de Lançamento: 1. Adição dos campos "Nº Tramo (4 dígitos)" e "Número da NF" para identificação precisa nos registros e no e-mail; 2. Remoção do campo/botão de observação nas etapas de horário; 3. Prova de erros e sanitização automática de datas (normalização inteligente de anos digitados com 2 dígitos, ex: 0026 -> 2026, e restrições de intervalo no picker); 4. Cálculo automático de Lead Time das etapas (Portaria ➔ Pátio, Pátio ➔ Expedição e Lead Time Total) exibido em painel dedicado no card e incorporado ao fim do corpo do e-mail; 5. Atualização do formato de assunto do e-mail com prefixo, sequência, tramo, número do tramo, NF e placa.'
  },
  {
    data: '2026-08-27',
    resumo: 'Admin > Módulos de Acesso & Subpermissões de Formulários: criação de sistema de subpermissões granulares para os grupos de formulários em `PageAccessModal.tsx` e `pages.ts`. Permite ao administrador selecionar quais grupos operacionais exibir para cada usuário (Portaria & Segurança Patrimonial, Logística & Expedição, RH & Departamento Pessoal e Almoxarifado). Ao selecionar o módulo geral "Formulários", todos os grupos são liberados por padrão ("se selecionar formulários, mostrar todos"), permitindo restrição pontual e independente por usuário com proteção de rotas e visualização personalizada no Hub `/formularios`.'
  },
  {
    data: '2026-08-27',
    resumo: 'Logística - Expedição & UX no Pátio: 1. Inversão e pareamento dos botões nos campos de horário e data (Hoje ao lado de Data, Agora ao lado de Hora); 2. Diálogo de confirmação para alteração ou limpeza de horários/datas pré-existentes, prevenindo toques acidentais em dispositivos móveis; 3. Botão "Enviar chegada por e-mail" com animação pulsante (`animate-pulse`) e destaque visual imediato após preenchimento da chegada.'
  },
  {
    data: '2026-08-27',
    resumo: 'Logística - Expedição & Auto-Save: 1. Auto-save / salvamento contínuo em segundo plano (debounce 800ms) a cada campo alterado, com indicador visual de status ("Salvando rascunho...", "Rascunho salvo") para garantir que nenhum dado seja perdido caso a página seja recarregada ou fechada; 2. Validação para habilitar o botão "Salvar e enviar e-mail" apenas quando todos os tramos possuírem o horário de expedição preenchido; 3. Adição de campos de data individuais para cada etapa (Portaria, Pátio, Expedição) na tabela `expedicao_tramos` do Supabase e na interface com botões rápidos "Hoje" e "Agora"; 4. Reorganização visual dos links de fotos anexadas em seção dedicada com marcadores no corpo do e-mail Outlook.'
  },
  {
    data: '2026-08-27',
    resumo: 'Admin > Cadastros Gerais & Gestão de E-mails (Outlook): nova aba "Destinatários de E-mail (Outlook)" em `/admin/cadastros` integrada à tabela `config_envio_emails` no Supabase e módulo `emailConfigApi.ts`. Permite ao administrador cadastrar, editar, excluir, ativar/inativar e testar no Outlook os destinatários (Para), cópias (CC, BCC) e assuntos padrão utilizados em todos os fluxos de envio do SISTEN (Cadastro SAP, Aviso de Chegada de Expedição, Relatório de Carregamento de Tramos, Relatório de Portaria e Chamados do Jurídico).'
  },
  {
    data: '2026-08-26',
    resumo: 'Admin > Cadastros Gerais & Vigilantes: nova página `/admin/cadastros` para centralização e gestão de tabelas mestres e listas suspensas do SISTEN. Inclui cadastro completo de Vigilantes da Portaria (tabela `port_vigilantes`), controle de status ativo/inativo em tempo real, matrícula, turnos e empresas prestadoras, com integração automática em todos os formulários da Portaria através do seletor inteligente `VigilanteSelect`.'
  },
  {
    data: '2026-08-26',
    resumo: 'Módulo Portaria & Segurança Patrimonial: digitalização completa dos 5 formulários operacionais da portaria TEN: 1. Controle de Entrada de Equipamentos e Ferramentas de Terceiros (FRM.SGP-0011, tabela `port_controle_equipamentos`); 2. Registro de Chegada de Transportes (FRM.SGP-0009, tabela `port_registro_transportes`); 3. Controle de Chegada e Saída de Carretas de Chapas (FRM.SGP-0020, tabela `port_controle_carretas`); 4. Relatório de Portaria & Ocorrências (FRM.SGP-0010, tabelas `port_relatorio_portaria` e `port_relatorio_ocorrencias`); 5. Lista de Presença — Briefing de Segurança (FRM.SGP-0013, tabelas `port_briefing_sessoes` e `port_briefing_participantes`). Inclui coleta de assinatura digital touch/canvas, gerador de relatórios e comprovantes oficiais em PDF padrão TEN, validador instantâneo de CPF de integração, contadores de pátio ao vivo e hub integrado em Formulários.'
  },
  {
    data: '2026-08-26',
    resumo: 'Formulários > Logística - Expedição: novo módulo para registro de carregamento de tramos com dados do veículo (cavalo, carreta, dolly), motorista, três marcações de tempo (chegada portaria, entrada pátio, expedição) preenchidas em momentos diferentes ao longo do dia, fotos comprimidas em cada etapa, observações livres por horário e envio de aviso parcial via e-mail assim que o caminhão encosta (portaria). Mobile-first: tramos recolhíveis, campos de placa maiores, câmera integrada no celular (capture="environment") + galeria. Tabelas: `expedicao_carregamentos`, `expedicao_tramos`, `expedicao_fotos` + bucket privado `expedicao-fotos`. Link assinado (90d) no e-mail (formato preservado: Segue dados para carregamento do T1 e T4...).'
  },
  {
    data: '2026-08-24',
    resumo: 'Gestão de APIs & IA: adicionada coluna "Usuário" na tabela de chamadas recentes de IA e no histórico de conversões markdown, permitindo auditar exatamente qual usuário/sessão realizou cada requisição às APIs (Gemini, OCR, Extrator).'
  },
  {
    data: '2026-08-24',
    resumo: 'Conversor Markdown: novo fluxo em duas etapas (carregar arquivos primeiro → conferir pré-visualização de qualquer documento na lista → botão "Converter tudo" para iniciar). Inclui leitor integrado de PDF/imagem lado a lado e reaproveitamento inteligente de cotações já convertidas no Supabase.'
  },
  {
    data: '2026-08-24',
    resumo: 'Gestão de APIs & IA: nova Edge Function `gemini-generate` no Supabase com proxy seguro para Google Gemini AI Studio (chaves AQ...). Nova aba "Gestão de APIs & IA" no Painel Administrativo com visão de endpoints, métricas de latência, playground de testes em tempo real e guia de segredos Supabase CLI.'
  },
  {
    data: '2026-08-23',
    resumo: 'Almoxarifado & Chegadas Físicas: nova tabela `almoxarifado_chegadas` no Supabase para registro de chegada física de itens com PO emitida antes do lançamento da MIGO no SAP. Nova aba "Almoxarifado" no Rastreio de Compras com marcação individual e em lote por data de chegada, e selo de auditoria "Chegou no almoxarifado" na Central de Compras (Sem MIGO).'
  },
  {
    data: '2026-08-20',
    resumo: 'Rastreio de Compras: aumento e fixação de larguras mínimas em pixels nas colunas da tabela e remoção do truncamento indevido nos números de RM, PO, datas e valores, garantindo visualização integral dos dados tanto no mobile quanto no desktop.'
  },
  {
    data: '2026-08-20',
    resumo: 'Fornecedores: habilitação de pesquisa pelo campo Nome Fantasia (`nome_fantasia`) no campo de busca textual da listagem de fornecedores cadastrados.'
  },
  {
    data: '2026-08-19',
    resumo: 'Nova importação SAP ZL0170 (Reconciliação Pedido x MIGO x MIRO): tabela `zl0170_miro`, módulo de parsing `src/lib/zl0170Miro.ts`, card de upload em AdminPanel e log tipo "ZL0170". Permite identificar a qual Pedido (PO) uma fatura/nota fiscal MIRO se refere — o FBL1N sozinho não tem essa informação (campo "Documento de compras" vem sempre vazio na extração usada).'
  },
  {
    data: '2026-08-19',
    resumo: 'Reportes de feedback (bugs e sugestões): disparo automático de notificações (in-app e Supabase) para todos os administradores ativos ao criar novo reporte, com deep link direto via context_key para a aba Reportes do AdminPanel (`/admin/feedback?id=...`).'
  },
  {
    data: '2026-09-28',
    resumo: 'Central de Compras (Sem MIGO, Compras e SapDetailModal): facilitação da cópia de números de PO e RM com botões dedicados de 1 clique, feedback visual ("Copiado!"), liberação de seleção de texto (select-text) e isolamento de eventos de clique (stopPropagation) para impedir abertura indesejada de modais ou colapso de acordeões.'
  },
  {
    data: '2026-08-19',
    resumo: 'Solicitações (fila coletiva): adição de campo para digitação e persistência do Número da RM SAP (`linked_rm_number`) no painel lateral de atendimento com sincronização no Supabase, indicador visual de RM na tabela e ampliação horizontal do modal de detalhes da solicitação (`RequestDetailsModal`) com grid responsivo multi-colunas.'
  },
  {
    data: '2026-08-16',
    resumo: 'Higienização e sanitização automática de textos técnicos SAP (materials): remoção de artefatos de truncamento/codificação do SAP ALV (ex: "旰掳籷" e ideogramas asiáticos decorrentes de estouro do limite de 255 caracteres) substituindo por "..." na ingestão (AdminPanel/ZL0169/ZL0162/localDb), na busca e em todas as telas de cotação/catálogo (Compras, SapDetailModal, Materials).'
  },
  {
    data: '2026-08-16',
    resumo: 'Expansão do módulo Almoxarifado: novas telas de Movimentações de Estoque (MB51 - 5 abas: Visão Geral, Giro & Cobertura, Idade do Estoque, Urgência de Compra, Estoque Mínimo) e Perfil de Consumo Semanal (mestre-detalhe por material com sparklines). Novas views SQL (`movimentacoes_analise.sql`, `estoque_reposicao.sql`) e módulos de cálculo (`movimentacoes.ts`, `giroEstoque.ts`, `reposicao.ts`, `consumoSemanal.ts`).'
  },
  {
    data: '2026-08-15',
    resumo: 'Nova importação SAP MB51 (Movimentação de Estoque): tabela `mb51_mov_estoque`, módulo de parsing `src/lib/mb51.ts`, modos de carga (Apenas Novos / Upsert vs Substituição Total), card de upload em AdminPanel e log tipo "MB51".'
  },
  {
    data: '2026-08-15',
    resumo: 'Criação da página Diretrizes: levantamento completo de regras de negócio, exibição, importação e tabelas do banco de todas as páginas do app (28 telas + rotinas de import do localDb.ts).'
  },
  {
    data: '2026-08-15',
    resumo: 'RM de serviço (começa com "17") nunca recebe MIGO no SAP — passou a ser excluída do grupo/contagem "Sem MIGO" na Central de Compras e no relatório Novidades.'
  },
  {
    data: '2026-08-15',
    resumo: 'RM de serviço (começa com "17") sem PO via ZL0132: passa a usar como fallback o número do campo "Pedido" do próprio ME5A para marcar a RM como "Processado".'
  },
  {
    data: '2026-08-15',
    resumo: 'Novo botão "Novidades" na Central de Compras: relatório por comprador (escopo por grupo SAP do usuário; admin vê tudo) com itens sem PO/MIGO, novas RMs/itens, exclusões e mudanças de quantidade da última importação ME5A. Nova coluna `import_logs.new_ris` (jsonb).'
  }
];

export const DIRETRIZES: DiretrizesDominio[] = [
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'conceitos-centrais',
    nome: 'Conceitos Centrais (leia primeiro)',
    icone: 'BookOpen',
    resumo:
      'Regras reutilizadas por muitas páginas diferentes. Documentadas uma única vez aqui; as seções de cada página abaixo só referenciam este bloco em vez de repetir a explicação.',
    paginas: [
      {
        id: 'regras-do-app',
        nome: 'Regras do app — valem para todo módulo',
        arquivo: 'CLAUDE.md · src/lib/imageCompression.ts · src/lib/codigosFormulario.ts',
        secoes: [
          {
            titulo: 'Foto e câmera sempre comprimem antes de subir',
            itens: [
              'Regra obrigatória: qualquer tela que aceite imagem — anexo, upload de galeria ou captura de câmera — comprime o arquivo ANTES de enviar ao Storage. Vale para módulo novo e para módulo existente que for alterado. Nunca suba o arquivo cru da câmera.',
              'Implementação única, não escreva outra: `comprimirImagemUpload(file)` (`src/lib/imageCompression.ts`) para API de módulo que sobe direto ao Storage; `prepareAttachment(file)` (mesmo arquivo) para input de anexo na UI, que já valida, aceita PDF e devolve preview.',
              'Padrão aplicado: 1600px no maior lado, JPEG qualidade 0,82. Devolve o arquivo original quando o navegador não decodifica o formato (HEIC fora do Safari) ou quando comprimir deixaria o arquivo maior. Parâmetros ajustáveis no segundo argumento, mas sempre pela função única.',
              'Motivo: a foto vem de celular em campo, com 3–8 MB cada. Sem reduzir, anexar três fotos vira minutos de espera na rede do pátio, e o egress do Supabase paga a conta.',
              'Já seguem a regra: Expedição (`expedicaoApi.enviarFoto`), SSMA/RID (`ssmaApi.uploadFotoStorage`, incluindo as fotos lançadas nas atualizações de desvio não sanado) e os anexos de solicitações (`prepareAttachment`).'
            ]
          },
          {
            titulo: 'Código de registro de formulário: MODULO-DDMMYY-INDICE',
            itens: [
              'Regra obrigatória: todo formulário identifica seus registros no formato `MODULO-DDMMYY-INDICE` — sigla do módulo, data em DDMMYY e índice sequencial com no mínimo dois dígitos. Ex.: `RID-030926-01`, `ASE-270826-12`.',
              'Implementação única em `src/lib/codigosFormulario.ts`: `gerarCodigoFormulario(prefixo, dataISO, indice)` monta o código, `proximoIndiceCodigo(prefixo, codigosExistentes)` calcula o próximo índice a partir do que já está gravado e `formatarDataDDMMYY(dataISO)` formata a data.',
              '`formatarDataDDMMYY` fatia a string ISO em vez de usar `new Date`: `new Date(\'2026-09-01\')` é meia-noite UTC e volta como 31/08 em UTC-3, o que geraria código com a data errada.',
              'O recorte do índice (reinicia por dia ou por mês) é decisão de cada módulo — o RID reinicia por mês (`obterProximoNumeroRegistroRid`). Documente a escolha junto da função que consulta o banco.',
              'Módulos legados com variação própria (`SUP-DDMMAA-NN` por dia, `ASE-DDMMAA-SETOR`, protocolos de portaria com sufixo aleatório) permanecem como estão: o código já está impresso em registro de produção e renumerar quebraria o histórico.'
            ]
          }
        ]
      },
      {
        id: 'motor-enriquecimento-sap',
        nome: 'Motor de status SAP — localDb.getEnrichedSAPRequisicoes()',
        arquivo: 'src/db/localDb.ts (~linha 3481)',
        secoes: [
          {
            titulo: 'O que é',
            itens: [
              'Função única que transforma as requisições SAP (ME5A) cruas em `EnrichedSAPRecord[]`, calculando status, atraso e alertas. É consumida por praticamente todas as telas de Suprimentos: Painel SAP, Central de Compras, Dashboards de Suprimentos, Rastreio de Compras, Dashboard inicial, e o relatório Novidades.',
              'Fonte do PO (`documento_compra`): 1º o servidor (`view_enriched_requisicoes`, join com `pedidosforn`/ZL0132); 2º fallback para o cache local de `pedidosforn`; 3º — só para RM de serviço (RM começando com "17") e só quando os dois anteriores não têm PO — o número do campo "Pedido" do próprio ME5A.',
              'Fallback ME2L dentro da própria `vw_sap_requisicoes_enriquecidas` (migrations `me2l_fallback_sem_po_contrato` de 2026-09-12 e `fix_me2l_fallback_material_match` de 2026-09-14): a extração ZL0132 do SAP tem uma lacuna real — ~67% dos pedidos que são call-off de contrato não aparecem nela. Quando a ZL0132 não acha nenhum PO para a RI (p.doc_compra IS NULL), a view faz fallback com `sap_me2l_pedido` casando obrigatoriamente por "Requisição de compra" E pelo código do "Material" (para materiais) ou por requisição (para serviços sem material, RMs 17), evitando que pedidos parciais de um item contaminem outros itens em aberto da mesma RM (como ocorria na RM 1100334325). Preenche `documento_compra`/`contrato_po`/`status_requisicao`/`origem_po`. Column `origem_po` (\'zl0132\' | \'me2l\' | null) existe só para auditoria/debug, não é consumida no front hoje.',
              'Fallback ME2L separado em `vw_sap_pedidos_enriquecidos` (migration `me2l_fallback_contrato_pedido_existente`): quando o PO já existe na ZL0132 mas a coluna `contrato` (EKPO-KONNR) vem vazia — bug de extração diferente do anterior —, `contrato_po` é completado via `sap_me2l_pedido.contrato_basico` casado por `documento_compras`. Essa view alimenta a materialized view `mv_pedidos_por_ri`, por isso `importME2LRaw` chama `refreshPedidosMatViews()` ao final — sem isso a correção só apareceria na próxima importação da ZL0132.'
            ]
          },
          {
            titulo: 'Campos calculados',
            itens: [
              '`hasPO`: verdadeiro quando existe `documento_compra` válido (não vazio, "0" ou "null") e a linha não foi marcada eliminada no SAP (`eflag_e = "L"` em pedidosforn, controlado por RI+documento, não pelo PO inteiro).',
              '`status_requisicao`: "Processado" se `hasPO`, senão "Sem PO". É o campo mais usado do sistema — quase toda tela usa esse booleano como corte "tem pedido / não tem pedido".',
              'Entregue: item é considerado entregue quando existe `data_migo` (data de recebimento físico/MIGO), independente do `item_status` manual do comprador. RM de serviço (prefixo "17") nunca recebe MIGO no SAP — por isso é excluída de qualquer grupo/contagem "Sem MIGO" (Central de Compras e relatório Novidades).',
              '`natureza`: derivada de `tipo_documento` — ZR01 Normal, ZR02 Urgente, ZR03 Máquina Parada, ZR04 Equipamento Pesado, ZR05–ZR08 variantes de Exportação, ZR09 Orçamento, ZR10 Subempreitada, ZR11/ZR16/ZR17 Serviço Normal/Urgente/MP.',
              '`lead_time_compras_meta` (dias ÚTEIS-meta para o comprador colocar o PO): 6 dias se natureza contém "urgente"; 2 dias se "máquina parada"/"MP"; 15 dias se "normal"; 30 dias (default) nos demais casos.',
              '`dias_em_aberto`: dias ÚTEIS (seg–sex, sem feriados de `core_feriados`; função `core_dias_uteis`, espelhada em `src/lib/diasUteis.ts`) entre `data_solicitacao` (exclusive) e hoje (inclusive). O aparelho refaz a conta com a data do dia, porque a cópia da view só é baixada a cada importação SAP.',
              '`atraso_comprador` = max(0, dias úteis de `data_solicitacao` até o MIGO (ou hoje) − `lead_time_compras_meta`).',
              '`faixa_atraso` (escala ordinal): Sem Atraso / 1-7 dias / 8-15 dias / 16-30 dias / Acima de 30 dias.',
              '`alerta` (usado em badges/filtros em quase todas as telas de Suprimentos): atraso > 15 dias E natureza Urgente/Serviço-Urgente → "⚠️ ESCALAR IMEDIATAMENTE"; atraso > 30 → "⚠️ AÇÃO URGENTE"; atraso > 15 → "⚡ ACOMPANHAR"; atraso > 7 → "📋 MONITORAR"; senão → "✅ OK".',
              '`status_atualizado`: "Concluído" (processado + entregue) / "Em Cotação" (flag `status_processamento="A"`) / "Crítico - Ação Urgente" (atraso>30) / "Atrasado" (atraso>15) / "Em Andamento" (atraso>0) / "No Prazo".'
            ]
          },
          {
            titulo: 'RM de serviço (prefixo "17")',
            itens: [
              'RM/requisição cujo número começa com "17" é considerada de Serviço (as demais, "11"/"12"/"13", são Material — ver também `src/lib/demandas.ts`).',
              'Nunca recebe registro de MIGO no SAP — todo lugar que calcula "Sem MIGO" precisa excluir explicitamente RM de serviço, senão ela aparece permanentemente como pendência que nunca vai ser resolvida.',
              'Pode ter o PO lançado diretamente no campo "Pedido" do próprio ME5A, sem passar pelo ZL0132 — por isso o fallback de PO descrito acima existe só para esse prefixo.'
            ]
          }
        ]
      },
      {
        id: 'transicoes-item-status',
        nome: 'Transições de status do item (pipeline do comprador)',
        arquivo: 'src/db/localDb.ts — isValidStatusTransition (~linha 3705)',
        secoes: [
          {
            titulo: 'Mapa de transições válidas de item_status',
            itens: [
              'aguardando cotação → cotação enviada',
              'cotação enviada → análise de cotações | aguardando cotação (volta)',
              'análise de cotações → aguardando aprovação PO | cotação enviada (volta)',
              'aguardando aprovação PO → pedido enviado | análise de cotações (volta)',
              'pedido enviado → aguardando coleta | aguardando aprovação PO (volta)',
              'aguardando coleta → em rota de entrega | pedido enviado (volta)',
              'em rota de entrega → entregue | aguardando coleta (volta)',
              'entregue → inativo',
              'inativo → nenhuma (estado terminal)',
              'Escape: de/para "inativo" ou "aguardando solicitante" é sempre permitido, de qualquer estado (arquivar e pausar de SLA funcionam de qualquer ponto do pipeline).',
              '⚠️ Atenção: essa função está definida no código mas hoje NÃO é chamada em nenhum lugar do app — `updateBuyerFields` grava `item_status` direto, sem validar a transição. É uma regra "desenhada" mas não aplicada em runtime; não presuma que o sistema bloqueia uma transição inválida de item.',
              'Não confundir com o status de `Request` (solicitações/chamados) — são duas máquinas de estado independentes. Ver domínio "Solicitações, Demandas & Aprovações".'
            ]
          }
        ]
      },
      {
        id: 'sistema-permissoes',
        nome: 'Sistema de permissões e roles',
        arquivo: 'src/lib/pages.ts, src/db/localDb.ts, src/types.ts',
        secoes: [
          {
            titulo: 'Valores de Role',
            itens: [
              '`admin`, `visualizador`, `solicitante`, `requisitante` (opera a fila coletiva — vê/responde TODAS as solicitações abertas, não só as próprias), `gestor`, `comprador`, `coordenador_suprimentos`, `atendente`, `pendente`.',
              '`Profile.roles` é um array (suporta múltiplos papéis), mas a única UI de edição (AdminPanel → Usuários → coluna "Nível de Acesso") é um `<select>` de valor único — na prática, cada usuário tem efetivamente 1 role.',
              '`UserStatus`: `pendente` | `ativo` | `inativo` — ortogonal ao role. Só `status === "ativo"` consegue logar.'
            ]
          },
          {
            titulo: '⚠️ Dois sistemas de permissão coexistem (importante para manutenção)',
            itens: [
              '1) `canAccessPage(user, pageId)` em `src/lib/pages.ts` — o mecanismo "oficial"/mais novo. Cada página tem `defaultRoles: Role[] | "*"` e, opcionalmente, `alwaysAdmin: true`. Admin sempre passa; senão checa override em `profiles.page_access[pageId]`; senão cai no `defaultRoles`. Usado por `Sidebar.tsx` (menu) e `PageAccessModal.tsx` ("Módulos de acesso").',
              '2) `hasPermission(user, module, action)` em `src/db/localDb.ts` — sistema RBAC mais antigo, matriz fixa por role (strings tipo `"materiais.visualizar"`, `"sap.visualizar_painel"`). NÃO considera `page_access` (overrides por usuário). Usado por `Sobre.tsx` (a tela Início migrou para `canAccessPage`).',
              'Consequência prática: um admin que restringe manualmente o acesso de um usuário via "Módulos de acesso" (mexe em `page_access`) NÃO afeta o que `Sobre.tsx`/`Dashboard.tsx` mostram como liberado para esse usuário, porque essas duas telas consultam o sistema antigo. Ao dar manutenção em permissões, sempre checar as DUAS fontes.',
              'A aba "Permissões (Matrix)" do AdminPanel é uma TERCEIRA fonte — uma tabela estática/hardcoded só para exibição, não lida de nenhum dos dois sistemas acima. Pode ficar desatualizada; não é fonte de verdade operacional.'
            ]
          },
          {
            titulo: 'Páginas com alwaysAdmin: true',
            itens: [
              'Não podem ser habilitadas via override de `page_access` para não-admins (o checkbox fica desabilitado no modal "Módulos de acesso") — mesmo assim, um role incluído no `defaultRoles` dessa página continua vendo-a normalmente; `alwaysAdmin` só bloqueia a customização por usuário, não restringe além do `defaultRoles`.',
              'Exemplos: todas as páginas do grupo Administração, como `admin_importacao_materiais` (Importação de Planilhas).'
            ]
          },
          {
            titulo: 'Grupo de compras SAP do usuário (comprador ↔ grupo)',
            itens: [
              '⚠️ Existem DOIS campos redundantes para a mesma ideia: `profiles.grupo_compras` (texto livre, um único código, editável para QUALQUER usuário ativo na aba Usuários — não só quem tem role comprador) e a tabela `buyer_groups`/`UserBuyerGroup` (relação N:N — `{user_id, group_code, is_primary}`, gerenciada só para quem tem role `comprador` na aba "Grupos de Comprador"). Os dois não são sincronizados automaticamente entre si.',
              'O padrão real usado no código para "este usuário é comprador do grupo X" (ex.: giulia.aquino → grupo 610) é `localDb.getBuyerGroupsForUser(user.id)` → lista de `group_code` — é essa função que o relatório Novidades e o filtro "Minhas RMs" do Painel SAP usam.',
              '`aprovador_setores?: string[]` (lista de `Sector.id`) é a única regra que decide quem aprova cada solicitação de compra em Aprovações — além de `admin`/`coordenador_suprimentos`, que sempre aprovam tudo independente dessa lista.'
            ]
          }
        ]
      },
      {
        id: 'mecanica-importacao',
        nome: 'Mecânica comum de todas as importações de planilha',
        arquivo: 'src/db/localDb.ts — reconcileSchema (~linha 4176)',
        secoes: [
          {
            titulo: 'Como o parser reconhece colunas',
            itens: [
              'Cada rotina de import declara uma lista fixa `{ header, field }[]` (ex.: `ME5A_COLUMNS`, `ZL0132_COLUMNS`, `FBL1N_COLUMNS`). `reconcileSchema` casa por IGUALDADE EXATA de string (minúsculas + trim) — não é fuzzy/aproximado.',
              'Suporta cabeçalhos duplicados na planilha (ex.: "Criado por" aparece 4x no ZL0132, "Item" 2x): o N-ésimo header repetido casa com o N-ésimo campo esperado com esse nome, na ordem declarada.',
              '`missingColumns`: headers esperados que não vieram na planilha (o campo fica `null`). `newColumns`: colunas da planilha sem correspondência conhecida — não são descartadas, viram `campos_extras[header]` (coluna JSONB "flex"), EXCETO em ZL0132/PedidosForn/ME3N, onde os autores optaram por não gravar `campos_extras` para não duplicar dado já mapeado em coluna própria.',
              'Detecção de delimitador de CSV NÃO é automática dentro de `localDb.ts` — quem escolhe é a tela de upload (`AdminPanel.tsx`) antes de chamar a função de import: `.csv` é sempre tratado como separado por `;`; `.xlsx`/`.xls` é lido via `XLSX.utils.sheet_to_json`.',
              'ME3N é a exceção: tem uma camada extra de tolerância por aliases textuais alternativos para nomes de coluna de data (ex.: aceita "fim da validade", "fim per.validade", "dt.fim validade" como sinônimos de `fim_validade`).'
            ]
          },
          {
            titulo: 'Padrões de carga: upsert incremental vs. substituição total',
            itens: [
              'Upsert incremental (compara com o que já existe, decide insert/update por chave, sem apagar o resto): ME5A (`onConflict: ri`), ZL0132/PedidosForn (`onConflict: ri,doc_compra`), Contatos (`onConflict: cod_vendor`), CidadeForn (`onConflict: forn_codigo`), ME3N/ME3M (`onConflict: documento_compras,item`), Materiais ZL0169 (`onConflict: material_code`).',
              'Substituição total (DELETE de tudo + INSERT do arquivo inteiro — usado quando a planilha é uma "foto" pontual, não incremental, ou quando não existe chave de linha confiável): ZL0024 (Estoque), FBL1N (Contas a Pagar), Tabela de Frete, ZL0170 (Reconciliação Pedido x MIGO x MIRO), ME2L (Pedidos de Compra).',
              'Toda importação grava um registro em `import_logs` com tipo, usuário, arquivo, contagens (lidos/inseridos/atualizados/eliminados), colunas ausentes/novas detectadas, e o detalhe das linhas ignoradas.'
            ]
          },
          {
            titulo: 'Log de importação: leitura leve vs. pesada',
            itens: [
              '`syncImportLogs()` (sync geral) busca só colunas leves dos 50 logs mais recentes — sem os campos JSONB pesados (`ignored_rows`, `missing_ris`, `new_ris`). Alimenta a listagem no AdminPanel com badges de contagem.',
              '`fetchImportLogDetail(id)` busca sob demanda o conteúdo pesado de UM log específico, só quando o admin expande a linha na UI (ou quando o relatório Novidades busca o último log ME5A). Motivo: a coluna `ignored_rows` sozinha já passou de 12MB no banco — baixar isso para todos os logs a cada sync seria o maior consumidor de egress do projeto.'
            ]
          }
        ]
      }
    ]
  },

  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'sap-compras',
    nome: 'Central de Compras & Painéis SAP',
    icone: 'ShoppingCart',
    resumo:
      'Ferramentas operacionais do comprador: acompanhar RMs, cotar fornecedores, rastrear entregas e visualizar indicadores gerenciais do setor de Suprimentos.',
    paginas: [
      {
        id: 'central-compras',
        nome: 'Central Compras',
        arquivo: 'src/views/Compras.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Ferramenta de cotação do comprador: agrupa itens por RM, cruza cada material com o histórico de fornecedores que já forneceram aquele código, e gera/envia "Carta Convite" (e-mail/WhatsApp) a um fornecedor ou em lote. Tem o botão "Novidades" (ver seção própria abaixo).'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Toggle "Sem PO" / "Sem MIGO" / "Todos": Sem PO = `status_requisicao==="Sem PO"`; Sem MIGO = Processado sem `data_migo` E que NÃO seja RM de serviço (prefixo "17" — nunca recebe MIGO, ver Conceitos Centrais).',
              'Match de fornecedor por material: busca em `pedidosforn` com `crf ilike "x"` (linha confirmada no SAP), por código de material com/sem zeros à esquerda, deduplicado por CNPJ mantendo o pedido mais recente.',
              'Para item já com PO, mostra o fornecedor do próprio pedido (não o histórico geral de material) — lógica: "quem tem o pedido, fala com ele para cobrar entrega".',
              'Texto técnico do material é injetado no corpo da Carta Convite. Para itens genéricos vinculados ao SISTEN, o texto técnico do catálogo SAP é desconsiderado (deixado em branco), a descrição é substituída pelo texto da observação digitada na solicitação e identificada com a tag [IG]; histórico de cotações já enviadas ao mesmo fornecedor é consultado para avisar o comprador antes de reenviar.',
              'Edição em lote: seleção múltipla de itens aplica status/data de uma vez.'
            ]
          },
          {
            titulo: 'Regras de exibição',
            itens: [
              'Filtros combináveis e dependentes entre si: RM, Comprador, Status, Alerta, Grupo de Mercadoria, Prioridade (1-5, pedida pelo solicitante no Rastreio de Compras) e Promessa de Entrega (intervalo de/até, estados com/sem data, atrasadas e prazos rápidos).',
              'Dois modos de visualização (cards/tabela); itens Sem PO sempre ordenados antes dos Processados.',
              'Ações de cotação: item único, item para todos os fornecedores históricos (BCC), ou lote selecionado.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`sap_requisicoes`/`pedidosforn` (via `getEnrichedSAPRequisicoes()`).',
              '`materials` — texto técnico do material, buscado sob demanda só para os códigos em tela.',
              '`pedidosforn` (`crf="x"`) — histórico de fornecedores por material.',
              '`cotacao_historico` — cotações já enviadas (auditoria).',
              '`contatos`/`cidadeforn` — telefone, e-mail, endereço do fornecedor.'
            ]
          },
          {
            titulo: 'Relatório "Novidades" (botão no topo da página)',
            itens: [
              'Componente `src/components/NovidadesModal.tsx`. Escopo por comprador: admin vê tudo; demais usuários veem só o(s) grupo(s) SAP vinculados a eles (`getBuyerGroupsForUser`).',
              'Cards "Itens sem PO" / "Itens sem MIGO": contagem de itens (não RMs), no escopo do usuário, já excluindo RM de serviço do "sem MIGO".',
              'Seções sempre relativas à ÚLTIMA importação ME5A (não é histórico acumulado — uma novidade só aparece uma vez, some na importação seguinte): "Novas RMs e itens" (lidos de `import_logs.new_ris`, distinguindo RM totalmente nova de item novo em RM já existente), "Excluídas" (de `import_logs.missing_ris`), "Mudança de quantidade" (de `import_logs.quantity_changes`).',
              'Para o campo `new_ris` ser populado, a importação precisa ter rodado com a versão do código que já grava esse campo — logs antigos (anteriores a 2026-08-15) ficam com essa lista vazia mesmo tendo itens novos, porque a coluna não existia ainda.'
            ]
          }
        ]
      },
      {
        id: 'sap-dashboards',
        nome: 'Gestão de Suprimentos (Dashboards)',
        arquivo: 'src/views/SapDashboards.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Painel gerencial em 5 abas para o coordenador/gestor de suprimentos: Visão Geral, Demandas (fluxo RM→PO), Carteira & Compradores, Fornecedores & Spend, Análise de Compras (histórico de preços).'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Classificação de demanda pelos 2 primeiros dígitos da RM: "11"/"12"/"13" → material, "17" → serviço. Criticidade por prefixo: "11"→normal, "12"→urgente, "13"→máquina parada.',
              'Item de projeto: código de material começando em "100000" (ignorando zeros à esquerda).',
              '`resolveDataCorte`: uma vez com PO colocado, o registro passa a "pertencer" ao período da `data_pedido`, não mais `data_solicitacao` — evita que uma RM antiga reapareça fora do período só por ter ganhado PO recentemente.',
              '`resolveComprador`: atribui o comprador por quem lançou o PO (`criado_por_pedido`), caindo para o `grupo_comprador` nominal da RM se ainda sem PO — cobre casos de troca/cobertura entre compradores.',
              'Spend soma `valor_total` só de itens com PO. Lead Time RM→PO é medido só sobre itens já convertidos em pedido.',
              'OTD (On Time Delivery): sem tolerância — 1 dia de atraso já conta. Duas bases: "fornecedor" (MIGO real vs. data prometida no PO) e "cliente" (real vs. o que o solicitante pediu).',
              'Aging da carteira aberta em faixas 0-7/8-15/16-30/31-60/>60 dias; 30 dias marca item como crítico.',
              'Janela padrão de análise: últimos 90 dias, comparada contra os 90 dias anteriores.'
            ]
          },
          {
            titulo: 'Regras de exibição',
            itens: [
              'Aba "Análise de Compras" não responde ao filtro global (usa base e filtros próprios).',
              'Aba ativa persistida na URL para ser compartilhável.',
              'Clique em gráfico faz drill-down (navega pro Painel SAP filtrado) ou abre modal de composição.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`sap_requisicoes`/`pedidosforn` (via `getEnrichedSAPRequisicoes()`).',
              '`compradores` (`grupo_compras, nome_comprador, usuario_sistema`) — mapa de comprador para atribuição de responsabilidade.'
            ]
          }
        ]
      },
      {
        id: 'rastreio-compras',
        nome: 'Rastreio de Compras',
        arquivo: 'src/views/RastreioCompras.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Tela do solicitante/usuário final: acompanha o ciclo de vida de cada compra até a entrega, com cronograma visual e canal de conversa por item com o comprador. Foco em materiais (RM de serviço é filtrada fora).'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Status exibido: "Entregue" se há `data_migo`; senão `item_status` (ou "Sem status").',
              '`dataPrevista` usa SÓ `data_entrega_prevista` (a promessa que o comprador digita manualmente) — nunca cai para `data_entrega_sap` (data de remessa do SAP), para não confundir a origem do prazo mostrado ao solicitante.',
              'Cronograma inclui só itens com data prevista válida e ainda sem MIGO — é agenda do que falta chegar, não histórico.',
              'Prioridade (1-5) pode ser pedida pelo próprio solicitante direto no item; a mais recente por RI prevalece.'
            ]
          },
          {
            titulo: 'Regras de exibição',
            itens: [
              'Filtros: busca, Tipo (Consumíveis/Projeto/Todos — default Consumíveis), Status, Setor, Ano, Escopo (Aberto = ainda sem entrega).',
              'Colunas de PREÇO/VALOR só aparecem para roles `comprador`, `coordenador_suprimentos`, `gestor` e `admin` (feature flag `rastreio_valores`) — demais usuários não veem valores monetários nesta tela.',
              'Deep-link `?ri=` abre direto o modal do item (usado em notificações).'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`sap_requisicoes`/`pedidosforn` (via `getEnrichedSAPRequisicoes()`).',
              'Tabela local de prioridades pedidas pelo solicitante.',
              'Grupos de mercadoria — decodifica código em descrição legível.'
            ]
          }
        ]
      },
      {
        id: 'historico-pedidos',
        nome: 'Histórico de Pedidos',
        arquivo: 'src/views/HistoricoPedidos.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Consulta histórica de compras por material (aba Consulta) e comparação de preços contra referência histórica corrigida pelo IPCA (aba Auditoria de Preços).'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Fonte é a view agregada `vw_historico_pedidos` (uma linha por fornecedor+pedido, `CRF="x"`) — base diferente de `EnrichedSAPRecord`.',
              '`pedido_parcial`: marca quando `0 < qtd_fornecida < qtd_pedido` — quantidade/valor ainda podem mudar até a entrega fechar.',
              'Auditoria de preços: cada compra passada é trazida a valor de hoje pelo IPCA. Confiança da referência: "Alta" = ≥5 compras e desvio-padrão em log <0.35; "Média" = ≥3 compras e <0.80; senão "Baixa". Só confiáveis (Alta/Média) entram no número de manchete.',
              'Veredito comparado contra faixa P25–P75 (não a mediana): abaixo de P25 = "Bom"; acima de P75 = "Atenção"; dentro = "Na faixa"; sem referência = "Sem referência".',
              'Lote atípico: quantidade fora de [mediana/3, mediana×3] — marca só informativa.',
              'Cálculo pesado (percentis sobre ~66 mil linhas) roda no Postgres (`mv_benchmark_material`); o cliente só reclassifica/agrega.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`vw_historico_pedidos` — base da aba Consulta.',
              '`mv_benchmark_material` / `vw_auditoria_compras` — percentis pré-calculados para Auditoria de Preços.',
              '`contatos`/`cidadeforn` — contato e endereço do fornecedor.'
            ]
          }
        ]
      },
      {
        id: 'estoque',
        nome: 'Estoque',
        arquivo: 'src/views/Estoque.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Posição atual de estoque por material e depósito, importada da transação SAP ZL0024 (é uma "foto" pontual — ver Importação ZL0024 no domínio Materiais/Almoxarifado).'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Classificação ABC (`classifyABC`, `src/lib/almoxarifado.ts`): por valor imobilizado acumulado — Classe A até 80% do valor total, B até 95%, C o resto. SEMPRE calculada sobre a posição inteira, nunca sobre o subconjunto filtrado — evita que um item "troque de classe" só por causa de um filtro de depósito.',
              'Item de projeto: código começando em "100000" (mesma regra do resto do sistema). `normalizeCode` remove zeros à esquerda para casar o mesmo material com formatações diferentes.'
            ]
          },
          {
            titulo: 'Regras de exibição',
            itens: [
              'Filtros: busca, Depósito, Tipo de Material, Classe do Item, Curva ABC, Grupo de Mercadorias, "Apenas com saldo".',
              'Deep-link vindo dos dashboards de almoxarifado pré-aplica filtros via querystring.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`estoque` (sincronizada da ZL0024).']
          }
        ]
      },
      {
        id: 'cadastros-sap',
        nome: 'Cadastros SAP',
        arquivo: 'src/views/CadastrosSap.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Fila de atendimento de Suprimentos para solicitações internas de cadastro de novo item/fornecedor no SAP — reaproveita a entidade `Request` genérica (`type === "cadastro_sap"`), não é dado SAP importado.'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'SLA por criticidade 1-5: {1: 120h, 2: 72h, 3: 24h, 4: 8h, 5: 2h} (default 24h). Pausado enquanto `status === "aguardando_solicitante"`.',
              'Tipo de cadastro: Item (Material) ou Fornecedor. Para Fornecedor, permite seleção entre "Novo Cadastro" e "Atualização de cadastro".',
              'No modo Atualização de cadastro: exige "Código Fornecedor SAP" e torna os demais dados opcionais (com prefixo "NOVO ") para preencher apenas o que vai mudar.',
              'Fluxo: aberto → em_atendimento (ao "Assumir") → aguardando_solicitante (pede esclarecimento, pausa SLA) → resolvido (nota + campo dedicado para digitar o "Código SAP do Fornecedor" ou "Cód. Material SAP", persistindo em `codigo_fornecedor_sap` e `codigo_sap_gerado`) → fechado.',
              'Atendente que assumiu, bem como perfis de coordenação/administração (admin, coordenador_suprimentos), acessam os formulários de esclarecimento e fechamento da demanda, além de permitir atualização pontual do código SAP pós-fechamento.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`core_solicitacoes` filtrado por `type="cadastro_sap"` (com colunas `registration_type`, `fornecedor_operacao`, `codigo_fornecedor_sap`, `codigo_sap_gerado`); `sectors`; anexos via tabela de attachments.']
          }
        ]
      },
      {
        id: 'sup-analise-cotacoes',
        nome: 'Análise de Cotações & Comparativo de Propostas',
        arquivo: 'src/views/AnaliseCotacoes.tsx · src/lib/cotacoesApi.ts · src/lib/mapaCotacao.ts',
        secoes: [
          {
            titulo: 'Visão geral e extração por inteligência artificial',
            itens: [
              'Módulo para registro, equalização e tomada de decisão comercial sobre propostas de fornecedores concorrentes.',
              'Suporta conversão e extração automatizada de propostas em PDF/imagem para Markdown estruturado via Edge Function `extrair-cotacao`, populando automaticamente itens, quantidades, valores unitários, impostos e condições comerciais.',
              'Fluxo em duas etapas no conversor: carregar arquivos → conferir pré-visualização lado a lado → acionar extração em lote.'
            ]
          },
          {
            titulo: 'Regras de negócio e equalização comercial',
            itens: [
              'Equalização comparativa: calcula e destaca o menor preço unitário por item e menor valor global da proposta.',
              'Composição de custos: adiciona frete estimado (CIF vs FOB), impostos não recuperáveis (ICMS, IPI, ISS) e condições de pagamento (dias para vencimento) no custo final equalizado.',
              'Código do processo de cotação: gerado no padrão `COT-DDMMYY-INDICE` com controle sequencial via `codigosFormulario.ts`.',
              'Itens genéricos: anexos e orçamentos vinculados a itens com a flag de genérico são rotulados com a tag "Uso Genérico" na galeria e banco de imagens.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`cotacao_processos`, `cotacao_processo_itens`, `cotacao_propostas`, `cotacao_proposta_itens`; bucket privado de anexos de cotação.'
            ]
          }
        ]
      },
      {
        id: 'sup-historico-cotacoes',
        nome: 'Histórico & Inteligência de Preços de Cotações',
        arquivo: 'src/views/HistoricoCotacoes.tsx · src/lib/cotacoesHistoricoApi.ts',
        secoes: [
          {
            titulo: 'Visão geral e pesquisa histórica',
            itens: [
              'Repositório unificado de propostas comerciais e orçamentos recebidos ao longo do tempo.',
              'Pesquisa multifacetada por descrição do material, número de cotação, código de processo, CNPJ ou razão social do fornecedor.'
            ]
          },
          {
            titulo: 'Análise de tendências e preços passados',
            itens: [
              'Exibe a evolução histórica de preços unitários praticados por fornecedor para cada família de materiais.',
              'Auxilia compradores e auditores a identificar variações atípicas de mercado e a fundamentar contrapropostas em negociações críticas.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`cotacao_propostas`, `cotacao_proposta_itens`, `cotacao_processos`.']
          }
        ]
      },
      {
        id: 'sup-vinculos-cotacoes',
        nome: 'Vínculos & Auditoria de Cotações',
        arquivo: 'src/views/CotacaoVinculos.tsx · src/lib/cotacaoVinculosApi.ts',
        secoes: [
          {
            titulo: 'Rastreabilidade ponta a ponta',
            itens: [
              'Amarração entre propostas de cotação extraídas e os registros oficiais de suprimentos: solicitações internas (`requests`), requisições de compra do SAP (`me5a_itens`) e pedidos de compra emitidos (`zl0132_compras`).',
              'Permite auditar se o item cotado corresponde à especificação da requisição aprovada e se a ordem de compra manteve as condições negociadas.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`cotacao_vinculos`, `cotacao_propostas`, `requests`, `me5a_itens`, `zl0132_compras`.']
          }
        ]
      },
      {
        id: 'sup-pendencias-processamento',
        nome: 'Pendências de Processamento de Compras',
        arquivo: 'src/views/PendenciasProcessamento.tsx · src/lib/supPendenciasApi.ts · src/lib/supPendenciasProcessamento.ts',
        secoes: [
          {
            titulo: 'Monitoramento de gargalos operacionais',
            itens: [
              'Painel analítico para acompanhar Requisições de Materiais (ME5A) que foram aprovadas mas ainda não tiveram cotação iniciada ou Pedido de Compra (PO) emitido.',
              'Mede o tempo decorrido desde a liberação da RM e classifica o envelhecimento da demanda em faixas de criticidade (dias úteis sem atendimento).'
            ]
          },
          {
            titulo: 'Gestão por comprador e SLA',
            itens: [
              'Distribuição das pendências por grupo de comprador SAP e grupo de mercadorias.',
              'Disparo de lembretes e cobrança operacional para agilizar a emissão das ordens de compra antes do prazo limite de entrega.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`me5a_itens`, `sup_grupos_comprador`, `sup_grupo_comprador_mercadorias`, `import_logs`.']
          }
        ]
      }
    ]
  },

  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'materiais-almoxarifado',
    nome: 'Materiais & Almoxarifado',
    icone: 'Package',
    resumo: 'Catálogo mestre de materiais do SAP, posição de estoque/valor imobilizado, análise de movimentações MB51 (giro, cobertura, idade, urgência, estoque mínimo) e perfil de consumo semanal.',
    paginas: [
      {
        id: 'materials',
        nome: 'Catálogo de Materiais SAP',
        arquivo: 'src/views/Materials.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Busca no catálogo mestre de materiais (180 mil+ linhas), acessível a praticamente todos os perfis — é a base para abrir solicitações. Busca sempre via RPC no servidor (nunca em memória, tabela grande demais).'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Busca cumulativa "AND" por chips: cada termo digitado vira um chip; a RPC `buscar_materiais_catalogo` filtra por materiais que casam com TODOS os chips.',
              'Status "Obsoleto": `status_sap==="Obsoleto"` OU `status_geral==="Z1"` OU `status_centro==="Z1"`; caso contrário "Ativo".',
              'Busca por texto técnico é opt-in (default desligado) — por padrão casa só na descrição breve.',
              'Paginação de 50/página; exportação CSV refaz a busca em lotes de 200 até um teto de 20.000 linhas.',
              'Sinais ao lado do material (saldo, RM aberta, "pedido a caminho") vêm da matview `mv_material_sinais`. "Pedido a caminho" = linha da `sap_zl0132_po` com entrega pendente (`qtd_fornecida` < `qtd_pedido`), sem MIGO, não eliminada (`eflag_e` diferente de L) e com `data_rc >= 2026-01-01`. Havendo mais de um PO aberto para o material, mostra a PRÓXIMA chegada (menor `dt_remessa`).',
              'O corte `data_rc >= 2026-01-01` não é arbitrário: é o mesmo horizonte que o cliente aplica a esse dataset no sync. Sem ele, o SAP devolve pedidos que nunca foram formalmente fechados — remessas chegando a 2015 — e o sinal viraria ruído. Ver `db/sql/views/material_sinais.sql`.'
            ]
          },
          {
            titulo: 'Regras de exibição',
            itens: [
              'Filtros: Status SAP, Unidade, TMAT/Tipo de Material, NCM, Categoria, Empresa (TEN2/AG).',
              'Praticamente todos os perfis logados enxergam esta página (permissão `materiais.visualizar` concedida a quase todos os roles).',
              '"Meus favoritos" é por usuário, persistido localmente.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['RPC `buscar_materiais_catalogo` (abstrai a tabela `materials`); matview `mv_material_sinais` (saldo/demanda/RM/PO por material), recalculada pela RPC `refresh_material_sinais` após cada importação SAP.']
          }
        ]
      },
      {
        id: 'almoxarifado-dashboards',
        nome: 'Dashboards do Almoxarifado',
        arquivo: 'src/views/AlmoxarifadoDashboards.tsx, src/lib/almoxarifado.ts',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Painel analítico de onde está o valor imobilizado em estoque, com KPIs, Curva ABC, e dois painéis de ação: "Compra Evitável" e "Divergência de PMM".'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Curva ABC sempre calculada sobre a posição INTEIRA (não sobre o filtro ativo) — decisão deliberada para manter estabilidade da classificação.',
              '"Compra Evitável": material com saldo em estoque > 0 E requisição de compra aberta (`status_requisicao==="Sem PO"`) ao mesmo tempo.',
              '"Divergência de PMM": compara Preço Médio Móvel do estoque com o último preço realmente pago; sinaliza quando a variação absoluta ultrapassa 20% (tolerância hardcoded).',
              '"Qualidade de Cadastro": sinaliza item sem `class_item`, sem `grupo_mercadorias` ou sem `preco_medio` preenchido.',
              'Gráficos de Top N (Grupo/Aplicação) mostram só os 10 maiores por valor, agregando o resto em "Outros".'
            ]
          },
          {
            titulo: 'Regras de exibição',
            itens: [
              'Controle de acesso restrito: permissão `almoxarifado.visualizar` concedida só a `comprador`, `coordenador_suprimentos` e `admin`.',
              'Drill-down por clique em qualquer gráfico abre modal com listagem agrupada por Grupo de Mercadoria.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`estoque` — posição bruta.',
              '`vw_estoque_analise` — último preço pago/fornecedor/data por material.',
              '`requisicoes` (via `getEnrichedSAPRequisicoes()`) — usado no painel Compra Evitável.'
            ]
          }
        ]
      },
      {
        id: 'almoxarifado-movimentacoes',
        nome: 'Movimentações de Estoque (MB51)',
        arquivo: 'src/views/Movimentacoes.tsx, src/lib/movimentacoes.ts, src/lib/giroEstoque.ts, src/lib/reposicao.ts',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Análise completa da base de movimentações SAP MB51 (`mb51_mov_estoque`) organizada em 5 abas especializadas: Visão Geral, Giro & Cobertura, Idade do Estoque, Urgência de Compra e Estoque Mínimo.',
              'Dados alimentados pelas views SQL `vw_mb51_classificada`, `vw_estoque_camada_fifo`, `vw_estoque_giro` e `vw_estoque_reposicao` (`db/sql/views/movimentacoes_analise.sql` e `db/sql/views/estoque_reposicao.sql`).'
            ]
          },
          {
            titulo: 'Abas e Regras de negócio',
            itens: [
              '1) Visão Geral: fluxo bruto de entradas/saídas por tipo de movimento (TMV), gráfico de série mensal, filtro por centro, depósito, categoria TMV e cálculo do lag NF→MIGO.',
              '2) Giro & Cobertura: identifica capital sem consumo (sem saída na janela), itens intocados na retomada da produção (sem movimento), materiais em excesso (cobertura > 365 dias) e ruptura iminente (cobertura < 15 dias).',
              '3) Idade do Estoque (FIFO Layering): rastreia a idade das camadas de estoque remanescentes por ordem de entrada MIGO. Lotes anteriores à reabertura da obra são sinalizados como "Anterior à reabertura / ≥ 3 anos". Exibe painel de conciliação entre a soma das camadas MB51 e o saldo atual no ZL0024.',
              '4) Urgência de Compra (Permanência do Lote): mede o tempo de permanência do lote até o consumo total. Classifica em Cross-docking (≤7d), Giro Normal (8-60d), Giro Lento (61-180d), Estoque Parado (>180d) e Entrada Antecipada (lotes consumidos rapidamente mas comprados com urgência/máquina parada).',
              '5) Estoque Mínimo (Reposição Heurística): calcula o ponto de pedido e estoque mínimo com base no consumo diário (médio/mediano), variabilidade da demanda, lead time real de reposição e dias de cobertura desejados. Recomenda: Repor Agora, Atenção, OK, Excessivo, Sob Demanda (demanda rara) ou Sem Demanda.'
            ]
          },
          {
            titulo: 'Regras de exibição & Filtros',
            itens: [
              'Filtros globais compartilhados: busca de material (com auto-complete por código e descrição), Grupo de Mercadorias, recorte de tipo de item (Projeto — código iniciante em "100000" — vs. Consumo).',
              'Aba ativa persistida na URL via querystring `?tab=geral|giro|idade|urgencia|minimo` para suporte a links diretos e compartilhamento.',
              'Acesso restrito aos perfis `admin`, `comprador` e `coordenador_suprimentos` (permissão `almox_movimentacoes`).'
            ]
          },
          {
            titulo: 'Tabelas e Views do banco (Supabase)',
            itens: [
              '`mb51_mov_estoque` — movimentações puras importadas.',
              '`tipo_mov_estoque` — classificação mestre dos tipos de movimento (TMV).',
              '`vw_mb51_classificada` — movimentações enriquecidas com categoria e flag de movimentação física.',
              '`vw_estoque_camada_fifo` — cálculo de camadas FIFO por MIGO.',
              '`vw_estoque_giro` — métricas de consumo, cobertura em dias, giro anualizado e dias sem movimento.',
              '`vw_estoque_reposicao` — estatísticas de consumo e lead time para dimensionamento de estoque mínimo.'
            ]
          }
        ]
      },
      {
        id: 'almoxarifado-controle-estoque',
        nome: 'Controle de Estoque (faixa da planilha x mínimo SISTEN)',
        arquivo: 'src/views/ControleEstoque.tsx, src/lib/controleEstoque.ts, src/lib/controleEstoqueApi.ts, src/lib/controleEstoqueExport.ts, src/components/almoxarifado/controleEstoque/, src/components/almoxarifado/EstoqueMinimoPanel.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Reproduz a aba CONTROLE MINIMO da planilha "1. Controle de Stk V2.0.xlsm" sobre as bases SAP já importadas (ZL0024, MB51, ME5A e ZL0132). O XLSM é só fonte de regra: nada dele é importado como base operacional.',
              'Uma linha por material. Depósitos, RMs e POs múltiplos aparecem no detalhamento e nunca duplicam os KPIs (a planilha tem 99 materiais repetidos e o XLOOKUP enxerga só a primeira RM/PO).',
              'Abas: Visão geral (KPIs e gráficos), Dossiê (também em `/almoxarifado/controle-estoque/dossie`; clicar numa linha abre a memória de cálculo da faixa, de onde quem tem permissão edita os parâmetros do material), Mínimo SISTEN (método estatístico existente, sobre os mesmos materiais do recorte) e Entradas x saídas. Filtros transversais: pesquisa por palavras-chave com chips AND (código, descrição, categoria, aplicação), depósito com código e descrição legível (ordenando ativos primeiro e inativos ao final), filtro de natureza Projeto vs Consumo (materiais iniciando em 100000 como projeto, demais como consumo), categoria, aplicação, status, RM, PO, recebimento e torre (BOM).',
              'Dossiê: uma linha por ligação RM → pedido contando a história do material — estoque, faixa (Stk Mínimo = mínimo da planilha; PR (RM) = quantidade a comprar), Sft STK/PR (mínimo SISTEN e 2× esse valor, a relação da planilha), status, cobertura, RM, requisitante, pedido e chegada. RM dividida em vários pedidos ocupa uma linha por pedido; pedido que atende várias RMs aparece em cada uma (marcado "compartilhado") mas conta uma vez nos totais do material; pedido em aberto sem RM entra como linha própria; material sem RM ocupa uma linha.',
              'Dossiê — chegada: a RM liga ao pedido por pedido + item do pedido (ME5A) e o recebimento (MB51 101/102) é casado por material + pedido + item. Situação SIM (recebido tudo), PARCIAL (entrega incompleta) ou NÃO; "chegou / pedido" com barra de progresso; "a chegar" vem da ZL0132 (eliminado `eflag_e = L` e encerrado `crf = X` não contam) e a linha abre a lista de entregas com data, documento, entrada/estorno e acumulado. Exporta XLSX do recorte visível.'
            ]
          },
          {
            titulo: 'Regras de negócio — faixa da planilha',
            itens: [
              'Consumo = baixa direta (TMV 221/222, líquida de estorno) + produção. Produção = saída de origem das transferências 311 líquida do estorno 312 — o 311 tem duas pernas (-/+) que somam zero, então só a perna negativa conta (decisão de negócio), valorada pelo preço médio SAP. Consumo/dia = consumo ÷ dias úteis (segunda a sexta) da janela configurada.',
              'Mínimo = ceil(consumo/dia × (lead time + intervalo de compra)); Máximo = floor(mínimo + consumo/dia × (lead time + intervalo de compra)); Comprar = max(máximo − saldo, 0); Valor = Comprar × preço médio SAP.',
              'Status: CRÍTICO quando saldo < mínimo; ALERTA quando saldo < máximo; OK nos demais. Sem consumo/parâmetro calculável o status é "Sem dados" — falta de dado nunca vira zero plausível.',
              'Padrões da planilha: lead time 15 dias e intervalo de compra 30 dias, editáveis por centro. O saldo usado na decisão exclui depósitos inativos; o histórico deles permanece no detalhamento.',
              'Ciclo RM → PO → recebimento: todas as RMs abertas (ME5A), POs pendentes (ZL0132: não eliminado `eflag_e <> L` e não encerrado `crf <> X`; a ZL0132 não traz centro, então assume o centro único da ZL0024) e recebimentos 101/102 casados por material + pedido (MB51), com quantidade líquida e última data.',
              'Mínimo recomendado SISTEN (`reposicao.ts`/`calcularSugestao`) é um resultado independente: usa lead time medido, frequência, variabilidade e percentil 90 do lote. Nunca sobrescreve a faixa da planilha nem o PMM SAP.'
            ]
          },
          {
            titulo: 'Exceções e auditoria',
            itens: [
              'Exceções manuais (mínimo/máximo, lead time, intervalo, quantidade por torre, tipo de gestão) ficam em `almox_controle_estoque_override` — uma ativa por material + centro, sempre com justificativa, autor e data; são inativadas, não apagadas. Substituem as células ocultas da planilha (L25, U1150:U1153, W1724).',
              'Parâmetros globais em `almox_controle_estoque_config`. Toda alteração em config/override grava linha em `almox_controle_estoque_auditoria` (trigger).',
              'Quantidade por torre só é automática quando projeto e código SAP dão valor único; com vários projetos a autonomia exige filtro de projeto ou exceção.'
            ]
          },
          {
            titulo: 'Acesso, exportação e tabelas',
            itens: [
              'Página `almox_controle_estoque` (restrita ao admin por padrão; demais usuários via Gestão de Acessos). Editar parâmetros e exceções exige a flag `almox_controle_estoque_editar`, espelhada no RLS por `has_page_access`.',
              'Exportação XLSX (Resumo, Controle_Estoque, Movimentacoes, RMs_Pedidos, Parametros) usa exatamente o conjunto filtrado visível; códigos SAP saem como texto.',
              'Fonte de leitura: `vw_almox_controle_estoque` (security_invoker), sobre `sap_zl0024_stk`, `sap_mb51_mov`/`vw_mb51_classificado`, `sap_me5a_rc`, `sap_zl0132_po` e BOM.'
            ]
          }
        ]
      },
      {
        id: 'almoxarifado-consumo-semanal',
        nome: 'Perfil de Consumo Semanal',
        arquivo: 'src/views/ConsumoSemanal.tsx, src/lib/consumoSemanal.ts',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Interface mestre-detalhe para análise do comportamento semanal de consumo por material ao longo do tempo.',
              'A lista lateral esquerda exibe sparklines miniaturas para preview visual da forma da curva de consumo antes de selecionar o item, permitindo diferenciar consumo regular de picos isolados.'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Agrupamento por semana de calendário ISO (segunda a domingo), cobrindo o histórico de movimentações MB51.',
              'Cálculo de semanas ativas (semanas com saída > 0), média por semana ativa (exclui semanas zeradas), pico semanal e saldo acumulado semana a semana.',
              'Linha de referência visual no gráfico destacando a semana de início da produção (`2026-05-01`).',
              'Normalização da escala vertical dos sparklines da lista pelo maior consumo semanal dentre os itens visíveis no filtro (garante comparação proporcional entre materiais de alto e baixo volume).'
            ]
          },
          {
            titulo: 'Regras de exibição',
            itens: [
              'Filtros: tipo de item (Projeto vs. Consumo), Grupo de Mercadorias, ordenação (Maior consumo, Mais regular, Consumo mais recente), filtro "Só com série (5+ semanas ativas)" e busca por texto/código.',
              'Painel de detalhe com 4 KPI Cards (Consumo no período, Semanas com saída, Média por semana ativa, Pico semanal) e gráfico de barras interativo de consumo x entradas por semana.',
              'Tabela expandível de valores para inspeção numérica direta dos dados do gráfico por semana.',
              'Acesso restrito aos perfis `admin`, `comprador` e `coordenador_suprimentos` (permissão `almox_consumo_semanal`).'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`mb51_mov_estoque` (via `localDb.fetchMb51()`).',
              '`vw_estoque_giro` (para cruzamento de Grupo de Mercadorias).'
            ]
          }
        ]
      },
      {
        id: 'almox-abrir-rm',
        nome: 'Abrir RM — Tradução e Exportação SAP',
        arquivo: 'src/views/AbrirRm.tsx · src/lib/almoxarifadoRm.ts · src/lib/almoxarifadoRmApi.ts',
        secoes: [
          {
            titulo: 'Visão geral e fluxo de abertura',
            itens: [
              'Converte solicitações de compra de materiais já aprovadas (Direta ou Estoque) em planilhas padronizadas de abertura de Requisição de Materiais (RM) prontas para processamento no SAP. Solicitações de serviço são excluídas desta fila pois seguem fluxo de contratação direto com Suprimentos.',
              'Gera arquivo XLSX com layout posicional exato: ID Req, Classificação, Item, Material (MATNR), Quantidade (MENGE), Depósito (LGOBE), Centro (NAME1), Grupo Compras (EKGRP).'
            ]
          },
          {
            titulo: 'Regras de conversão e campos padrão',
            itens: [
              'Depósito (LGOBE): "1000" para materiais com destino a estoque (até 10/11/2026 era "0001"); "0050" para compras diretas (inclui serviço e tipo vazio).',
              'Centro operacional (NAME1): fixado em "TEN2" (unidade fabril única). Categoria de remessa (ELPEI): fixada em "D".',
              'Grupo de Compras (EKGRP): atribuído dinamicamente pelo vínculo de grupo de mercadorias x comprador responsável (`sup_grupo_comprador_mercadorias`). Em caso de ausência de vínculo ou item fora de catálogo, aplica o fallback padrão "575" com aviso prévio em tela.',
              'Tratamento de itens genéricos: se o item foi sinalizado como genérico, o código SAP selecionado como referência é mantido na coluna MATNR e o texto técnico/observação recebe o prefixo obrigatório "ITEM GENÉRICO: [OBS]", alertando a equipe de compras sobre a especificação sob medida sem invalidar a linha no SAP.'
            ]
          },
          {
            titulo: 'Auditoria de exportações e tabelas do banco',
            itens: [
              'Cada lote gerado é registrado na tabela `almox_rm_exportacoes` e as solicitações vinculadas são gravadas em `almox_rm_exportacao_solicitacoes`.',
              'Permite filtrar em tela solicitações "Apenas não exportadas" para evitar duplicidade de abertura no SAP, além de manter histórico de data, hora e responsável pela exportação.',
              'Tabelas: `almox_rm_exportacoes`, `almox_rm_exportacao_solicitacoes`, `requests`, `request_items`, `sup_grupo_comprador_mercadorias`.'
            ]
          }
        ]
      }
    ]
  },

  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'fornecedores-contratos',
    nome: 'Fornecedores, Contratos & Frete',
    icone: 'Truck',
    resumo: 'Cadastro mestre de fornecedores, vigência de contratos, demandas jurídicas e simulação de custo de frete.',
    paginas: [
      {
        id: 'fornecedores',
        nome: 'Fornecedores',
        arquivo: 'src/views/Fornecedores.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Cadastro mestre de fornecedores em duas sub-abas: "Cadastrados" (com ficha em `contatos`) e "Não Cadastrados" (aparecem em pedidos SAP mas sem ficha).'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Detecção de "Não Cadastrados": cruza `contatos` (código SAP + CNPJ sem máscara) com `pedidosforn`; só entra na lista se NEM o código NEM o CNPJ existirem em `contatos`.',
              'Se a ficha não tem cidade/UF, busca fallback em `cidadeforn` pelo código do fornecedor.',
              'Status obrigatório (5 valores): Atualizado, Em Atualização, Pendente, Sem SAP, Inativo — novo cadastro nasce "Pendente".',
              'Código SAP (`cod_vendor`) é chave única — erro de duplicidade ao tentar cadastrar um já existente.'
            ]
          },
          {
            titulo: 'Regras de exibição',
            itens: [
              'Só `admin` ou `comprador` podem cadastrar/editar/promover um "não cadastrado" — demais usuários veem em modo somente leitura.',
              'Filtros: busca, Classificação, Status, UF, Cidade (dependente da UF), "Com telefone"/"Com e-mail".'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`contatos` (leitura/escrita); `pedidosforn` (leitura); `cidadeforn` (leitura/cache local).']
          }
        ]
      },
      {
        id: 'sup-avaliacao-fornecedores',
        nome: 'Ava. Fornecedor',
        arquivo: 'src/views/AvaliacaoFornecedores.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Três abas: Ocorrências (rotina do comprador), Avaliação FRM.SUP-0005 (ao menos uma por ano por fornecedor) e Painel de fornecedores (pedidos/itens da ZL0132 × ocorrências).',
              'Página nasce só para admin (regra 4); o acesso dos compradores é liberado na Gestão de Acessos (`sup_avaliacao_fornecedores`).'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Ocorrência: um lançamento OCF-DDMMYY-NN (índice por mês, gerado no banco) por fornecimento, com N ocorrências em `ocorrencias` (jsonb). Cada tipo pertence a uma categoria e alimenta uma pergunta do FRM (`TIPOS_OCORRENCIA` em `lib/avaliacaoFornecedores.ts`).',
              'Sugestões: POs com pendência de recebimento (não cancelada) ou de NF (causas ligadas ao fornecedor) dos últimos 120 dias que ainda não estão em `origem_refs` de um registro nem foram dispensados (`sup_aval_sugestoes_dispensadas`). Pendências do mesmo tipo no PO viram uma ocorrência só.',
              'FRM.SUP-0005: pesos da planilha oficial (Custo 10, Prazo 20, Atendimento 10, Qualidade 20, MA/SMS/RS/Ética 10 cada). Faixas da avaliação final (padrão SISTEN até o procedimento definir): ≥ 80% Positiva/Manter, ≥ 60% Regular/Desenvolver, abaixo Negativa/Desqualificar — `FAIXAS_FRM`.',
              'Respostas sugeridas: ocorrência do tipo ligado à pergunta marca a resposta negativa; 4.1 compara POs com não conformidade de item/NF com os POs do período (até 5% = Médio, acima = Alto); MA/SMS sem ocorrência sugerem "Não aplicável".',
              'Edição e exclusão só do autor ou admin (RLS `form_pode_editar`); leitura para comprador, coordenador de Suprimentos, admin e quem tem a página liberada.',
              'FMEA (futuro): gravidade (S) e onde foi detectado (D) já ficam por ocorrência; `vw_sup_aval_ocorrencias_itens` abre uma linha por ocorrência para contar a frequência (O).'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`sup_aval_ocorrencias`, `sup_aval_frm`, `sup_aval_sugestoes_dispensadas`; view `vw_sup_aval_ocorrencias_itens`; RPCs `sup_aval_buscar_fornecedores`, `sup_aval_pedidos`, `sup_aval_sugestoes`, `sup_aval_painel` (lê `sap_zl0132_po`, `sup_pend_recebimento`, `sup_pend_processamento_nf`).']
          }
        ]
      },
      {
        id: 'contratos-demandas',
        nome: 'Contratos — sub-página Demandas (Kanban Jurídico)',
        arquivo: 'src/components/contratos/TabDemandas.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Quadro Kanban dos chamados abertos para o setor Jurídico (minutas, aditivos, distratos, consultas).']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Uma `Request` entra no quadro se `type==="chamado"` E (setor de destino é Jurídico OU `category_id` está entre as categorias jurídicas OU o setor é considerado jurídico por `isJuridicoSector`).',
              'A coluna "Aberto" é fixa (primeira, não reordenável); as demais são customizáveis por usuário (ordem, rótulo, visibilidade).',
              'Status é único e real: mover um card grava direto o `status` da `request` — reflete automaticamente em "Minhas Solicitações", não existe "status só do quadro".',
              'Ordenação dentro da coluna: criticidade desc, depois mais recente primeiro.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`requests`; `sectors`.']
          }
        ]
      },
      {
        id: 'contratos-lista',
        nome: 'Contratos — sub-página Lista (vigência ME3N)',
        arquivo: 'src/components/contratos/TabContratosLista.tsx, src/lib/contratos.ts',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Lista consolidada de contratos de fornecimento (SAP ME3N) por documento, com foco em controle de vigência.']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Unidade de análise é o CONTRATO, não o item: linhas de `me3n_contratos` (fallback `me3m_contratos`) são agrupadas por `documento_compras`, somando valores. Itens eliminados no SAP (`codigo_eliminacao==="L"`) são descartados antes de agrupar.',
              'Vigência (`calcStatusVigencia`): sem `fim_validade` → "Sem vigência informada"; dias restantes <0 → "Vencido"; ≤90 dias (constante `DIAS_ALERTA_VENCIMENTO`) → "Vencendo em breve"; senão → "Vigente".',
              'Status exibido: se existir edição manual em `contratos_detalhes`, ela prevalece (Ativo/Inativo/Em Processamento); sem edição, é derivado da vigência (Vigente/Vencendo→Ativo; Vencido/Sem info→Inativo — nunca sugere "Em Processamento" sozinho).',
              'Ordenação padrão: urgência primeiro (Vencido > Vencendo em breve > Vigente > Sem vigência informada).',
              'Campos complementares (Gestor, Escopo, PO, Modalidade, Vigência texto livre, Status) ficam em tabela separada (`contratos_detalhes`, upsert por `documento_compras`) — sobrevivem a reimportações do ME3N.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`me3n_contratos` (fallback `me3m_contratos`); `contratos_detalhes`.']
          }
        ]
      },
      {
        id: 'contratos-auditoria',
        nome: 'Contratos — sub-página Auditoria (contrato × pedidos × FBL1N)',
        arquivo: 'src/components/contratos/TabAuditoria.tsx, src/components/contratos/ContratoAuditoriaModal.tsx, src/lib/contratosAuditoria.ts, src/lib/contratosAuditoriaApi.ts',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Relatório por contrato: valor global (ME3N), pedidos de call-off, lançado/pago/em aberto no Financeiro (FBL1N), saldo, consumo e ocorrências de auditoria, com exportação em Excel (Resumo, Ocorrências, Lançamentos, Alterações). Aba visível só com a permissão `sup_contratos_auditoria` (nasce só admin).']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'A FBL1N vem sem pedido: o vínculo é contrato → pedidos (ZL0132.contrato; ME2L.contrato_basico quando falta na ZL0132) → MIRO (ZL0170.numero_pedido) → documento contábil (ZL0170.numero_doc_contabil = FBL1N.numero_documento).',
              'A ZL0170 multiplica cada MIRO pelas MIGOs do pedido: ela é só ponte; valor lançado/pago vem da FBL1N deduplicada. Valor da MIRO só é estimado quando não há partida na FBL1N.',
              'Partida do fornecedor sem MIRO é atribuída ao contrato só se o fornecedor tiver um contrato ("a conferir"); com mais de um, fica em "sem contrato definido". KZ/ZP/AB (pagamento/compensação) não contam como lançado.',
              'Estorno de MIRO (MR8M) compensado sem pagamento é marcado `anulada` em `vw_contratos_aud_fbl1n` e fica fora das somas e da checagem de NF repetida.',
              'Ocorrências: lançado acima do valor global (crítico só se a parte via MIRO já estoura), pedidos acima do contrato, consumo ≥80%, lançamento fora da vigência, mesma NF em documentos diferentes (RE/KR/FI), partida vencida ou bloqueada, pago com atraso, fornecedor divergente, MIRO sem FBL1N, MIRO paga × FBL1N aberta, lançado sem pedido, faturado acima da parcela, fatura mensal que subiu sem parcela que acuse, saldo que não cobre até o fim da vigência, pedido sem valor, alterações de valor/vigência, vigente há 60 dias sem lançamento. Cada tipo pertence a uma categoria (Valor e saldo, Faturamento, Pagamento, Vínculo com o SAP, Cadastro e histórico), com orientação do que conferir.',
              'Contrato mensal (modalidade com "mens"/"N meses"): faturado somado por mês de competência (data da NF) e comparado à parcela do cadastro. Crítico quando o valor acima vem nos últimos 2+ meses seguidos ou o excedente soma uma parcela; 2–3 parcelas exatas no 1º mês ou depois de mês vazio são acúmulo, não excedente. Por demanda/medição, a parcela é teto por documento (alerta).',
              'Projeção: ritmo = mediana dos últimos 3 meses faturados × meses até o fim (o mês final conta se a vigência vai até o dia 20), contra o saldo da vigência (lançado fora dela não consome). Não projeta sem fatura há mais de 2 meses. Crítico quando falta ao menos um mês de ritmo.',
              'Alterações: gatilhos em `sap_me3n_contrato` (upsert da importação ME3N) e `contratos_detalhes` gravam campo, de, para e autor em `sup_contratos_alteracoes`. Histórico a partir de 16/11/2026.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`vw_contratos_aud_pedidos`, `vw_contratos_aud_fbl1n`, `vw_contratos_aud_partidas`, `vw_contratos_aud_partidas_sem_pedido`, `vw_contratos_aud_cobertura`, `sup_contratos_alteracoes` (migration `20261116120000_contratos_auditoria.sql`).']
          }
        ]
      },
      {
        id: 'frete-estimator',
        nome: 'Estimador & Calculadora de Frete',
        arquivo: 'src/views/FreteEstimator.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Simulação de custo de frete rodoviário (Fracionado ou Veículo Dedicado) origem→destino, com base em tabela de tarifas importada.']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Fracionado: faixa de peso decide a tarifa (≤10/20/30/50/70/100kg, acima disso R$/kg); se a tarifa "acima de 100kg" não estiver cadastrada, usa a de 71-100kg como teto.',
              'Dedicado: usa direto o valor do veículo escolhido (Fiorino, 3/4, Toco, Truck, Carreta até/acima de determinada tonelagem).',
              'Pedágio cobrado por fração de 100kg (arredondado para cima, mínimo 1 fração).',
              'ICMS "por dentro" (gross-up): `total = subtotal / (1 − icms%/100)` — não é um percentual simples sobre o subtotal.',
              'Comparativo Fracionado vs. Dedicado é sempre contra o Fiorino (menor veículo dedicado cadastrado), não contra o veículo atualmente selecionado pelo usuário.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['Tabela de frete via `localDb.getTabelaFrete()` (importada por planilha própria — ver Importação Tabela de Frete).']
          }
        ]
      },
      {
        id: 'diligenciamento',
        nome: 'Diligenciamento (dentro da Central de Compras, filtro "Sem MIGO")',
        arquivo: 'src/components/suprimentos/DiligenciamentoSemMigoTable.tsx, src/lib/diligenciamento.ts, src/lib/diligenciamentoApi.ts, src/views/Compras.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Não é página própria: é o conteúdo do filtro "Sem MIGO" da Central de Compras (`Compras.tsx`, `poFilter === \'Sem MIGO\'`) — esse recorte já É "PO emitido, ainda sem chegada", então virou a mesma pergunta do Diligenciamento, sem precisar de uma segunda tela. A rota histórica `/suprimentos/diligenciamento` continua viva (redireciona para `/suprimentos/compras` com o filtro já selecionado, via prop `poFilterInicial`), mas não existe mais como página nem como entrada em `lib/pages.ts` — o acesso é o mesmo de Central de Compras (`sup_central_compras`).',
              'Acompanhamento de pedidos de compra (PO/ZL0132) já emitidos e ainda sem chegada: fornecedor, valor, remessa, previsão de chegada calculada, transportadora e faturamento da transportadora.',
              'Não importa dado novo do SAP: `Compras.tsx` já filtra `poFilter === \'Sem MIGO\'` como `status_requisicao === \'Processado\' && !data_migo && !isServicoRM(...)` sobre `getEnrichedSAPRequisicoes()` (o mesmo dado que Rastreio Compras e a chegada no almoxarifado usam) — a tabela de diligenciamento recebe esse resultado já filtrado/buscado pelos filtros da própria Central de Compras (RM, comprador, alerta, grupo de mercadoria, prioridade, promessa, busca) e só acrescenta as colunas novas.',
              'Uma linha por item (RI), não por PO agrupado — mais simples que o desenho original em página própria, e mais parecido com o resto da Central de Compras.'
            ]
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Previsão de chegada = `dt_remessa (data_entrega_sap) + dias corridos`. Os dias vêm de `sup_prazos_transporte`, chaveada por (UF do fornecedor, transportadora), com cascata: (1) UF+transportadora exatos; (2) UF com transportadora em branco (padrão da UF); (3) UF e transportadora em branco (padrão global). Sem remessa OU sem prazo cadastrado, a tela mostra o motivo em vez de inventar uma data (`motivoSemPrevisao`).',
              'UF do fornecedor: prioriza `cidadeforn.estado_uf` (populado pela própria importação da ZL0132, coluna Rg); cai para a `regiao_uf` bruta do próprio pedido quando o fornecedor ainda não tem linha em `cidadeforn` — mesma prioridade de `lib/historicoAnalytics.ts`.',
              'Decisão de produto: **não** usa `sup_fretes` (tabela do Estimador de Frete, com lead time por rota) como fonte deste prazo — o prazo do diligenciamento é mantido pelo próprio comprador, sem depender do cadastro de frete. As duas tabelas coexistem de propósito; não unificar sem revisitar a decisão.',
              'Transportadora é texto livre por item (`sup_diligenciamento_itens.transportadora`), sem tela de cadastro: o autocompletar (`<datalist>`) é a lista das já digitadas antes, deduplicada por `normalizarChaveTransportadora` (trim + minúsculas + espaços colapsados). Trocar a transportadora de um item limpa a previsão manual dele — uma data digitada à mão para uma transportadora não deve sobreviver escondida atrás da escolha de outra.',
              'Previsão manual (`previsao_manual`) sobrepõe a calculada quando o comprador edita a data diretamente; `null`/vazio volta a usar o cálculo. Edição é sempre por item (RI) — não existe mais edição em lote por PO (existia no desenho original em página própria; a tabela plana por item não precisa disso).',
              'Chegada confirmada é só leitura aqui: vem de `almoxarifado_chegadas` (mesma tabela que o botão "Confirmar chegada" do Rastreio Compras grava, uma linha por RI) — o mesmo mapa que `Compras.tsx` já carregava para o selo "Chegou no almoxarifado" do badge de PO é reaproveitado, sem buscar de novo.',
              'Toda mudança de previsão (manual ou por troca de transportadora) é levada automaticamente ao Rastreio Compras: grava `data_entrega_prevista` via `localDb.updateBuyerFields` (preservando `obs_comprador`/`item_status` do RI — essa função sempre regrava a observação inteira) e em seguida confirma com `localDb.confirmDeliveryDate`, que copia para `data_entrega_confirmada` — a única data que o Rastreio exibe ao solicitante. Nunca escreve em `dt_remessa` (ZL0132): é dado bruto do SAP, sobrescrito na próxima importação, e o Rastreio deliberadamente nunca usa a remessa do SAP como prazo (ver módulo Rastreio Compras).',
              'Botão "Cobrar" (disponível por item na tabela desktop e nos cartões mobile): abre janela modal para envio de e-mail de cobrança e alinhamento de status ao fornecedor. Resolve automaticamente os e-mails de contato do fornecedor a partir de `localDb` / `sup_fornecedores_contatos` (geral e representante; abre em branco caso não existam no cadastro), preenche o título como "Atualização do PO-[numero do PO]" e monta texto cordial listando os itens do PO com quantidades e datas previstas de entrega, oferecendo botões para copiar o conteúdo ou abrir no Outlook (via protocolo `mailto:` com verificação de limite de caracteres).'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`sup_diligenciamento_itens` (por `ri`: transportadora, faturamento da transportadora, previsão manual — CRUD direto via `lib/diligenciamentoApi.ts`, fora do cache do `localDb`, mesmo padrão de `rhApi.ts`/`portariaApi.ts`).',
              '`sup_prazos_transporte` (chave `uf, transportadora`, ambos podendo ser vazios para os níveis genéricos da cascata; `dias_corridos`), mantida pelo comprador na própria tabela ("Prazos de trânsito").',
              'Leitura: `sap_zl0132_po`/`pedidosforn`, `vw_sap_requisicoes_enriquecidas`, `cidadeforn`, `almoxarifado_chegadas`, `sap_me5a_rc` (via os métodos já existentes do `localDb`).'
            ]
          }
        ]
      },
      {
        id: 'calc-impostos',
        nome: 'Calc Impostos (Calculadora Fiscal)',
        arquivo: 'src/views/CalcImpostos.tsx, src/lib/calcImpostos.ts',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Calculadora tributária e fiscal para simulação, apuração de impostos (ICMS, PIS, COFINS, IPI) e formação do preço líquido para aquisições destinadas a Uso e Consumo ou Ativo Imobilizado.',
              'Permite aos compradores e gestores simular propostas de fornecedores, conferir notas fiscais e determinar o custo real de aquisição por item e por lote de compras.'
            ]
          },
          {
            titulo: 'Regras de negócio e fórmulas de cálculo',
            itens: [
              'Preço Bruto (Valor da NF): `Preco_com_Impostos * (1 + Aliq_IPI)`.',
              'IPI Apurado: `(Preco_Bruto / (1 + Aliq_IPI)) * Aliq_IPI`. O IPI compõe a base de cálculo do ICMS para Uso e Consumo ou Imobilizado (art. 13, § 1º, II da LC 87/1996 - Lei Kandir).',
              'Base de Cálculo do ICMS: `Preco_Bruto * Fator_Reducao` caso o fator esteja entre 0 e 1 (ex: Convênio 52/91, fator 0,6667 / 33,33% desoneração); caso contrário, base integral igual ao Preço Bruto.',
              'ICMS Apurado: `Base_ICMS * Aliq_ICMS`.',
              'PIS e COFINS Apurados: calculados sobre o preço da mercadoria (`Preco_com_Impostos * Aliq`).',
              'Preço Líquido (Dedução de Impostos): `Fator_Efetivo_ICMS = Fator_Reducao * Aliq_ICMS * (1 + Aliq_IPI)`; `Carga_Total_Por_Dentro = Fator_Efetivo_ICMS + Aliq_PIS + Aliq_COFINS`; `Preco_Liquido = (Preco_Bruto / (1 + Aliq_IPI)) * (1 - Carga_Total_Por_Dentro)`.',
              'Preço Líquido Unitário: `(Preco_Liquido / Quantidade) * Unidade_de_Preco`, com tratamento de segurança contra divisão por zero (assumindo quantidade mínima de 1).',
              'Presets Fiscais (IVA): C1 (Geral interna 18%), C2 (Interestadual 12% — origem N/NE/CO e ES), C3 (Interestadual 7% — origem Sul/Sudeste exceto ES), C4 (Importados 4%), C5 (Industrializado c/ IPI 10%), A3 (Ativo Imobilizado com redução de base Convênio 52/91) e Isento/Simples.'
            ]
          },
          {
            titulo: 'Interface e recursos de produtividade',
            itens: [
              'Painel em duas colunas responsivas com parâmetros de entrada à esquerda e demonstrativo com memória de cálculo à direita.',
              'Cards de KPI em destaque para Preço Bruto NF, Preço Líquido Total e Preço Líquido Unitário.',
              'Barra gráfica de decomposição visual mostrando a proporção percentual da mercadoria líquida e de cada imposto na NF.',
              'Tabela discriminando cada imposto com base de cálculo, alíquota nominal, alíquota efetiva e valor apurado em R$.',
              'Memória de cálculo passo a passo exibindo as fórmulas com os valores numéricos reais substituídos.',
              'Botão "Copiar Memória" com exportação textual formatada para clipboard (pronta para justificativa de compra, RFQ ou pedido SAP).'
            ]
          }
        ]
      }
    ]
  },

  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'solicitacoes',
    nome: 'Solicitações, Demandas & Aprovações',
    icone: 'ClipboardList',
    resumo: 'Fluxo completo de uma solicitação: criação, fila de atendimento, aprovação, acompanhamento pelo solicitante e relatórios agregados.',
    paginas: [
      {
        id: 'solicitacoes-central',
        nome: 'Central de Solicitações',
        arquivo: 'src/views/SolicitacoesCentral.tsx, src/components/solicitacoes/RequestDetailPanel.tsx, src/lib/solicitacoesCentral.ts, src/lib/solicitacoes.ts',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: [
              'Tela única do módulo, em `/solicitacoes`. Substitui as três telas anteriores — Minhas Solicitações (`MyRequests.tsx`), a fila coletiva (`Solicitacoes.tsx`) e Aprovações (`Approvals.tsx`) —, que liam a mesma tabela `requests` com três recortes escritos em lugares diferentes e divergentes entre si.',
              'A lista é agrupada por *o que precisa de você*, não por status: faixas "Aguardando você", "Novidades desde a sua última visita", "Em andamento" e "Concluídas" (esta última recolhida por padrão).',
              'Abas de escopo: "Precisa de mim", "Minhas", "Do meu setor" e "Todas". Cada uma é um recorte do mesmo universo, não uma página diferente.',
              'Rotas históricas `/solicitacoes/minhas`, `/solicitacoes/todas` e `/solicitacoes/aprovacoes` continuam atendidas e abrem a Central já no escopo correspondente — links salvos, e-mails antigos e notificações já enviadas seguem funcionando.'
            ]
          },
          {
            titulo: 'Permissões',
            itens: [
              'Os ids `sol_minhas`, `sol_todas` e `sol_aprovacoes` deixaram de ser páginas e viraram feature flags em `lib/pages.ts`, com os mesmos ids e papéis padrão de antes: o `page_access` já gravado nos perfis continua valendo, só que agora libera abas em vez de itens de menu.',
              'A aba "Todas" usa o mesmo `solicitacoesVisiveis` de antes (admin vê tudo; gestor "puro" vê só o próprio setor), deliberadamente: o redesenho reorganiza a navegação, não afrouxa nem aperta quem vê o quê.',
              'O recorte pessoal (`podeVer`) soma: quem abriu, quem aprova aquele setor, o gestor dos setores acompanhados e quem opera a fila daquele tipo. Rascunho é sempre privado ao autor, nem admin vê.'
            ]
          },
          {
            titulo: 'Pendências ("Aguardando você")',
            itens: [
              'Compra `pendente` → "Aprovar ou devolver", para quem aprova aquele setor.',
              'Para quem abriu: `em_revisao` → "Ajustar e reenviar"; `aguardando_solicitante` → "Responder ao atendente"; `rascunho` → "Terminar o rascunho"; chamado resolvido/fechado sem nota → "Avaliar o atendimento".',
              'Para quem opera: chamado `aberto`/`reaberto` → "Assumir o chamado"; chamado `em_atendimento` cujo último comentário público é do solicitante → "Responder o solicitante"; cadastro SAP em triagem → "Triar o cadastro"; compra `aprovada` sem comprador → "Assumir a compra".',
              'Distinção deliberada entre pendência e novidade: uma mensagem nova é aviso, não tarefa — só vira pendência quando o status diz que a bola está com aquela pessoa. Sem isso a aba "Precisa de mim" encheria de coisas que não exigem ação e perderia o sentido.'
            ]
          },
          {
            titulo: 'Novidades e leitura',
            itens: [
              'Estado de leitura por usuário em `sisten_sol_leitura_<userId>` (IndexedDB, via `localDb`): `marco_zero`, `por_solicitacao` e `ultima_visita`.',
              '`marco_zero` é gravado no primeiro acesso e tudo anterior conta como lido — sem ele, o primeiro uso mostraria anos de histórico como novidade e o recurso nasceria sem credibilidade.',
              'É novidade o comentário ou a mudança de status feita por OUTRA pessoa depois da última abertura daquela solicitação. Nota interna só é novidade para quem pode lê-la.',
              'A faixa "Novidades" usa um retrato do estado de leitura congelado na montagem da tela: sem isso, a linha sumiria embaixo do cursor no instante do clique.',
              'Abrir uma solicitação também marca como lidas as notificações do sino ligadas a ela — ler é dar ciência.'
            ]
          },
          {
            titulo: 'Painel de detalhe (`RequestDetailPanel`)',
            itens: [
              'Um só painel para todo mundo; o que muda é o que a pessoa pode fazer. Reúne o stepper e o histórico (que eram de Minhas), os itens com "copiar itens" e a nota interna (que eram da fila) e o painel de decisão com sinais do catálogo SAP e exportação em PDF (que eram de Aprovações).',
              'Stepper: compra tem 5 passos, cadastro SAP tem 3, chamado tem 4. `rejeitada`/`cancelada` saem do trilho e exibem um aviso em vez de etapa ativa.',
              'Decisão de compra: Aprovar → "aprovada"; Devolver → "em_revisao"; Rejeitar → "rejeitada". As duas últimas exigem justificativa. Toda decisão notifica o solicitante.',
              'Avaliação de satisfação: só para chamado resolvido/fechado, 1 a 5 estrelas, somente leitura depois de enviada.',
              'Ações operacionais profundas continuam no módulo de origem: o painel oferece o link "Abrir em Cadastros SAP / no Helpdesk / na Central de Compras" para quem opera aquela fila.',
              'Reabertura automática segue valendo: chamado `aguardando_solicitante` volta para `em_atendimento` quando o próprio solicitante comenta.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`requests` (inclui `linked_rm_number`), `request_items`, `request_comments`, `request_status_history`, `request_attachments`, `sectors`, `core_notificacoes`; sinais de catálogo via `materials`.']
          }
        ]
      },
      {
        id: 'new-request',
        nome: 'Nova Solicitação',
        arquivo: 'src/views/NewRequest.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Formulário único para os três canais — Compra, Cadastro SAP, Chamado — com autosave de rascunho e reaproveitamento em modo edição.']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Criticidade é sempre obrigatória, nos 3 canais.',
              '"Item Genérico" (sem código SAP) torna o campo Observação obrigatório.',
              '`has_no_sap_code`: código SAP só é considerado completo com exatamente 8 caracteres.',
              'Status inicial: compra nasce "pendente" (aguardando aprovação do gestor); cadastro SAP e chamado nascem "aberto" (vão direto pra fila, sem aprovação).',
              'Numeração: RPC `proximo_numero_solicitacao(criticidade)`, com fallback local por contador de criticidade.',
              'Notificações automáticas na criação: compra notifica aprovadores do setor (severidade crítica se criticidade≥4); compra criticidade=5 em setor SESMT/Saúde-Segurança dispara alerta extra 🚨 para todo o staff desses setores; chamado ao Jurídico notifica também quem tem a permissão `juridico_notificar`.',
              'Editar uma compra já aprovada DESFAZ a aprovação e volta para "pendente", notificando quem já trabalhava nela.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`compradores`, `materials` (busca); `requests`, `request_items`, `request_attachments`, `sectors`, `profiles`; RPC `proximo_numero_solicitacao`.']
          }
        ]
      },
      {
        id: 'reports',
        nome: 'Relatórios',
        arquivo: 'src/views/Reports.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Exibição consolidada do relatório de Faturamento GW Jacobina (Wallboard), com avanço sequencial de torres, faturamento e expedição de tramos, e gráfico de ritmo temporal.']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Acesso liberado universalmente para visualização de faturamento na rota `/relatorios` (módulo Geral).',
              'Consome o componente Wallboard com matriz de avanço das torres (preenchimento sequencial priorizando expedidos, depois faturados), KPIs em tempo real e atualização automática a cada 2 minutos.',
              'Permite abrir e editar o lançamento de qualquer tramo diretamente a partir dos cliques interativos nos gráficos e régua.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`fin_fat_gwjaco`; RPC `fin_fat_editar`; log em `fin_fat_alteracoes`.']
          }
        ]
      },
      {
        id: 'sol-aprovacoes',
        nome: 'Painel de Aprovações & Governança de Compras',
        arquivo: 'src/views/Aprovacoes.tsx · src/lib/aprovacoes.ts',
        secoes: [
          {
            titulo: 'Alçada e hierarquia de aprovação',
            itens: [
              'Workflow multinível para liberação orçamentária de solicitações de compra antes do envio a Suprimentos.',
              'Governança por alçada: gestores de setor aprovam solicitações originadas nos setores configurados em seu perfil (`aprovador_setores`). Usuários com perfis "admin" e "coordenador_suprimentos" possuem visão global de todas as aprovações pendentes.'
            ]
          },
          {
            titulo: 'Destaque visual de itens genéricos e validações',
            itens: [
              'Itens sinalizados como genéricos são destacados com badge vermelho evidente ("Genérico") e alerta visual no card da solicitação e na tabela expandida.',
              'Obrigatória a conferência da observação detalhada justificada ("ITEM GENÉRICO: [OBS]") e dos anexos/orçamentos de referência pelo aprovador antes da deliberação.'
            ]
          },
          {
            titulo: 'Deliberação, devolução e notificações',
            itens: [
              'Ações disponíveis: Aprovar (avança a solicitação para a fila de Suprimentos / Almoxarifado), Devolver (retorna ao status "em_revisao" com exigência de justificativa para adequação pelo solicitante) e Rejeitar (encerra a solicitação como "rejeitada").',
              'Cada ação dispara notificações automáticas no sino in-app e sincronização em tempo real no Supabase.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`requests`, `request_items`, `request_attachments`, `sectors`, `profiles`, `notifications`.']
          }
        ]
      }
    ]
  },

  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'financeiro',
    nome: 'Financeiro',
    icone: 'Wallet',
    resumo: 'Consulta e análise gerencial das contas a pagar (relatório SAP FBL1N). Tabela `zl0170_miro` (ZL0170) importada à parte guarda a reconciliação Pedido x MIGO x MIRO — ainda sem tela própria, mas já é a fonte para ligar uma fatura FBL1N ao Pedido (PO) de origem.',
    paginas: [
      {
        id: 'contas-pagar',
        nome: 'Contas a Pagar',
        arquivo: 'src/views/ContasPagar.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Consulta operacional dos lançamentos FBL1N, agrupados por fornecedor com expansão para o detalhamento.']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Status: "Compensado" se há `data_compensacao` (ou `doc_compensacao` preenchido e válido); senão "Em aberto". "Vencido" = em aberto com `vencimento_liquido` < hoje.',
              'Total em Aberto = soma de `-montante_moeda_doc` (FBL1N vem com sinal de crédito/negativo, é invertido para exibir positivo) de tudo não compensado.',
              'Montante Pago por fornecedor soma só compensações com valor positivo — estornos negativos não entram.',
              'Ordenação padrão (sem coluna escolhida): maior exposição em aberto primeiro.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`vw_fbl1n_c_pagar_analise` (única fonte, paginada em blocos de 1000).',
              'A coluna `documento_compras` do FBL1N (mapeada para o Pedido de compra) vem sempre vazia na extração usada — não dá pra ligar fatura a PO só com FBL1N. Para isso, cruzar com `zl0170_miro` por `numero_doc_contabil` (= `numero_documento` do FBL1N) ou `doc_miro`, que traz `numero_pedido` (ver import-zl0170 em Rotinas de Importação SAP).'
            ]
          }
        ]
      },
      {
        id: 'contas-pagar-analise',
        nome: 'Análise de Contas a Pagar',
        arquivo: 'src/views/ContasPagarAnalise.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Dashboards sobre as mesmas partidas do FBL1N: evolução temporal, distribuição por tipo, ranking de fornecedores, aging.']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Partida em aberto = sem `doc_compensacao` E sem `data_compensacao`. Exposição = `-montante_moeda_doc` das partidas abertas.',
              'Buckets de aging: Vencido / até 7 dias / até 30 dias / 30+ dias / sem vencimento informado.',
              'Série temporal usa a primeira data não nula entre `data_pagamento`, `data_compensacao`, `vencimento_liquido`, `data_lancamento`, nessa ordem de prioridade.',
              'Filtro de período padrão: ano corrente inteiro, com atalhos de 1º/2º semestre.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`vw_fbl1n_c_pagar_analise` (mesma fonte de Contas a Pagar).']
          }
        ]
      },
      {
        id: 'reconciliacao-pedidos',
        nome: 'Reconciliação PO x Pgto',
        arquivo: 'src/views/ReconciliacaoPedidos.tsx',
        secoes: [
          {
            titulo: 'Visão geral',
            itens: ['Rastreamento de liquidação financeira de pedidos de compra (PO x MIRO x FBL1N), permitindo verificar se todas as notas fiscais faturadas já foram pagas sem consultar documento a documento.']
          },
          {
            titulo: 'Regras de negócio',
            itens: [
              'Status Consolidado do Pedido: "Totalmente Pago" (todas as NFs compensadas/pagas), "Parcialmente Pago" (ao menos 1 NF paga e ao menos 1 em aberto), "Em Aberto" (nenhuma NF compensada) ou "Pendente Faturamento" (sem faturas MIRO lançadas).',
              'Cruzamento relacional: `sap_zl0170_miro.numero_doc_contabil` = `sap_fbl1n_pagar.numero_documento`.',
              'Total Faturado = soma de `montante_miro` das faturas do pedido.',
              'Total Pago = soma do montante de faturas com `data_compensacao`, `doc_compensacao` ou `data_pagamento` preenchidos.',
              'Total em Aberto = Total Faturado - Total Pago.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`vw_pedidos_conciliacao_pagamentos` (visão consolidada agrupada por `numero_pedido`).',
              '`vw_pedidos_conciliacao_detalhes` (visão detalhada com MIGO, MIRO, doc contábil, vencimento e compensação).'
            ]
          }
        ]
      }
    ]
  },

  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'admin',
    nome: 'Administração, Usuários & Permissões',
    icone: 'ShieldCheck',
    resumo: 'Gestão de usuários, setores, permissões, autenticação e ferramentas exclusivas de administrador.',
    paginas: [
      {
        id: 'admin-usuarios',
        nome: 'AdminPanel — Usuários',
        arquivo: 'src/views/AdminPanel.tsx (aba Usuários)',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Fila de "aprovações pendentes" = perfis com `status==="pendente"`.',
              'Coluna "Nível de Acesso": substitui o array `roles` inteiro do usuário por UM único role selecionado — mesmo o schema suportando múltiplos roles, esta é a única UI de edição.',
              'O usuário logado não pode se auto-inativar (botão desabilitado).',
              'Coluna "Grupo Compras" grava `profiles.grupo_compras` (texto livre) — ver ressalva de duplicidade com `buyer_groups` em Conceitos Centrais.',
              'Coluna "Aprovador" grava `aprovador_setores`/`aprovador_cadastro_sap`, salvando a cada interação (sem botão de confirmar).'
            ]
          }
        ]
      },
      {
        id: 'admin-setores',
        nome: 'AdminPanel — Setores',
        arquivo: 'src/views/AdminPanel.tsx (aba Setores)',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Cada setor tem dois toggles diretos: "É Apoio? (Suporte)" (`is_support`) e "Helpdesk Ativo?" (`helpdesk_enabled`), sem confirmação.',
              '`sap_area_code` (usado para cruzar com `vw_demandas.area_solicitante` nos Dashboards de Suprimentos) não é exibido nem editável nesta aba.'
            ]
          }
        ]
      },
      {
        id: 'admin-permissoes',
        nome: 'AdminPanel — Permissões (Matrix)',
        arquivo: 'src/views/AdminPanel.tsx (aba Permissões)',
        secoes: [
          {
            titulo: '⚠️ Atenção',
            itens: [
              'É uma tabela puramente ESTÁTICA/hardcoded no componente — não lê `lib/pages.ts` nem `hasPermission` nem `page_access`. Serve só como referência visual aproximada e pode ficar desatualizada em relação às regras reais. Não tratar como fonte de verdade operacional (ver Sistema de Permissões em Conceitos Centrais).'
            ]
          }
        ]
      },
      {
        id: 'admin-importacao-materiais',
        nome: 'AdminPanel — Importação de Catálogo (Materiais)',
        arquivo: 'src/views/AdminPanel.tsx (aba Importação Catálogo)',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Painel "Referência de Códigos SAP" mostra o maior código já cadastrado (7 dígitos, 18 dígitos/prefixo 100000 e ativos de 5 dígitos iniciados em 4) e sugere o próximo código de corte para a próxima extração incremental no SAP.',
              'Ver detalhamento completo em Materiais & Almoxarifado → Importação de Materiais (ZL0169/ZL0162).'
            ]
          }
        ]
      },
      {
        id: 'admin-grupos-comprador',
        nome: 'AdminPanel — Grupos de Comprador',
        arquivo: 'src/views/AdminPanel.tsx (aba Grupos de Comprador)',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Lista só usuários com role `comprador`. Grupo "principal" precisa necessariamente estar contido na lista de grupos relacionados (validado antes de salvar).',
              'Ver ressalva de duplicidade com `profiles.grupo_compras` em Conceitos Centrais → Sistema de permissões.'
            ]
          }
        ]
      },
      {
        id: 'admin-helpdesk-config',
        nome: 'AdminPanel — Config. Helpdesk',
        arquivo: 'src/views/AdminPanel.tsx (aba Config. Helpdesk)',
        secoes: [
          {
            titulo: '⚠️ Atenção — tela majoritariamente decorativa',
            itens: [
              'Só é possível selecionar setores já marcados com `helpdesk_enabled=true` na aba Setores.',
              'A matriz de SLA por criticidade e as listas de categorias de triagem exibidas são HARDCODED no componente (comparando o ID do setor contra strings literais "9"/"3") — não há CRUD real de categorias, apesar do texto da tela sugerir gestão. Nada aqui é persistido no banco a partir desta aba.'
            ]
          }
        ]
      },
      {
        id: 'admin-feedback',
        nome: 'AdminPanel — Reportes (Feedback)',
        arquivo: 'src/views/AdminPanel.tsx (aba Reportes)',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Consome `feedback_reports`: qualquer usuário autenticado pode INSERIR um reporte, mas só quem tem role `admin` pode LER (RLS) — tanto a tabela quanto os prints no bucket `feedback-screenshots`, porque os screenshots podem conter dados sensíveis (ex.: valores de compra atrás do flag `rastreio_valores`).',
              'Ao cadastrar um reporte novo (bug ou sugestão), o sistema dispara automaticamente uma notificação (`notifications`) para todos os administradores ativos com context_key no formato `feedback:<id>`. O clique na notificação abre diretamente os detalhes do reporte correspondente no AdminPanel.',
              'Admin pode mudar `status` (novo/em_analise/resolvido/arquivado) e escrever nota interna.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`feedback_reports`; `notifications`; bucket `feedback-screenshots`.']
          }
        ]
      },
      {
        id: 'auth-flow',
        nome: 'Autenticação — Login, Cadastro, Redefinição de Senha',
        arquivo: 'src/views/Login.tsx, Signup.tsx, ResetPassword.tsx',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Login via Supabase Auth; se o profile ainda não existir (trigger falhou), cria um default com `roles: ["visualizador"]`, `status: "ativo"` — é fallback defensivo, não o caminho normal.',
              'Gate de status no login: `pendente` → força logout com "Aguarde a autorização do administrador"; `inativo` → força logout com "Conta inativa. Procure o administrador". Só `ativo` completa o login.',
              'Signup chama `supabase.auth.signUp` e, em seguida, força `signOut()` imediatamente para impedir login automático — o usuário precisa aguardar aprovação.',
              'Auto-cadastro restrito aos domínios corporativos (`ten.ind.br`, `agnet.com.br`, `agterceiro.com.br`, incl. subdomínios) — ver `src/lib/authDomains.ts`. A checagem roda na tela Signup e também em `localDb.signup`, para não depender só da UI.',
              'Redefinição de senha usa `supabase.auth.updateUser` diretamente (usuário já autenticado pelo token do link de e-mail) — não pede a senha atual.',
              'Fluxo de redefinição de senha: `redirectTo` aponta para `window.location.origin/` (sem fragmentos de hash como `/#/reset-password`, evitando que o GoTrue do Supabase invalide o parâmetro e faça fallback para localhost). O App e o ResetPassword tratam eventos de recuperação de sessão e estados de erro/expiração de OTP diretamente.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`profiles`; `activity_logs`; Supabase Auth (`auth.users`).']
          }
        ]
      },
      {
        id: 'profile-view',
        nome: 'Meu Perfil',
        arquivo: 'src/views/ProfileView.tsx',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Troca de senha não pede a senha atual (mesma lógica do fluxo de redefinição).',
              'Bloco "Grupos de Compras SAP" (somente leitura) só aparece se o usuário tem role `comprador`.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`profiles`; Supabase Auth; `buyer_groups` (leitura).']
          }
        ]
      },
      {
        id: 'helpdesk',
        nome: 'Helpdesk (Atendimento)',
        arquivo: 'src/views/Helpdesk.tsx',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Escopo por setor: atendente só vê chamados com `target_sector_id === user.sector_id` — não vê todos os chamados do sistema.',
              'Fluxo: aberto → em_atendimento → (aguardando_solicitante ↔ em_atendimento) → resolvido/fechado. Transferência só lista setores com `helpdesk_enabled=true`.',
              '⚠️ KPIs do dashboard (MTTR, parte do SLA%, CSAT) são majoritariamente SIMULADOS/heurísticos no código atual — "MTTR: 1.8h" é hardcoded, `slaCompliance` é uma fórmula aproximada, não uma medição real de prazo por criticidade. Não interpretar como indicador confiável de SLA real.',
              '⚠️ Nomenclatura de criticidade 1-5 diverge entre telas (Helpdesk usa "Baixa/Média/Alta/Crítica/Parada de Setor"; Config. Helpdesk no AdminPanel usa "Baixa/Moderada/Urgente/Crítica/Impeditiva") — mesma escala numérica, rótulos diferentes.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`requests` (`type="chamado"`); `request_comments`; `sectors`.']
          }
        ]
      },
      {
        id: 'usage-dashboard',
        nome: 'Uso do App',
        arquivo: 'src/views/UsageDashboard.tsx',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Só admin. Todos os dados vêm de funções RPC do Postgres (`usage_kpis`, `usage_active_users`, `usage_page_ranking`, `usage_by_hour`, `usage_user_summary`, `usage_user_timeline`) sobre a tabela bruta `usage_events` — nunca select direto na tabela bruta pela UI.',
              'Tempo de permanência em página é derivado no SQL (diferença entre eventos consecutivos da mesma sessão), não gravado no client.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`usage_events` (via RPCs); `profiles`.']
          }
        ]
      },
      {
        id: 'dashboard-inicio',
        nome: 'Início (Dashboard pessoal)',
        arquivo: 'src/views/Dashboard.tsx',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              '"Aguardando Aprovação" conta pelo SETOR do usuário logado, não pela lista real de `aprovador_setores` — pode divergir do que a tela de Aprovações mostraria para o mesmo usuário.',
              'KPIs extras (Usuários Pendentes/Ativos, Materiais Cadastrados, Total de Solicitações) só aparecem para `admin`.',
              'Botões de ação rápida "Painel SAP"/"Dashboards SAP" usam o sistema de permissão antigo (`hasPermission`), não `canAccessPage` — ver ressalva em Conceitos Centrais.'
            ]
          }
        ]
      },
      {
        id: 'sobre',
        nome: 'Sobre o SISTEN',
        arquivo: 'src/views/Sobre.tsx',
        secoes: [
          {
            titulo: 'Regras de negócio',
            itens: [
              'Página institucional/onboarding — mostra a "trilha de uma compra" e quais módulos o usuário pode abrir. Usa `hasPermission` (sistema antigo) para decidir os cadeados, então pode divergir de um override feito em "Módulos de acesso" (que mexe no sistema novo).'
            ]
          }
        ]
      },
      {
        id: 'admin-cadastros',
        nome: 'Cadastros Gerais (Vigilantes, E-mails Outlook, Níveis de Mercadoria, Prazos de Entrega)',
        arquivo: 'src/views/CadastrosAdmin.tsx · src/lib/emailConfigApi.ts · src/lib/portariaApi.ts',
        secoes: [
          {
            titulo: 'Visão geral e centralização',
            itens: [
              'Página administrativa `/admin/cadastros` para gestão de tabelas mestres, listas suspensas e configurações de disparo de mensagens.'
            ]
          },
          {
            titulo: 'Vigilantes da Portaria',
            itens: [
              'Cadastro e controle de status de vigilantes (tabela `port_vigilantes`), matrículas, turnos e empresas contratadas.',
              'Abastece automaticamente o componente `VigilanteSelect` utilizado em todos os 6 formulários da Portaria e na passagem de plantão.'
            ]
          },
          {
            titulo: 'Destinatários de e-mails (Outlook)',
            itens: [
              'Gestão de gatilhos na tabela `config_envio_emails` com definição de destinatários principais (Para), cópias (CC, CCO) e assuntos padronizados.',
              'Cobre os fluxos de Solicitação de Cadastro SAP, Expedição de Tramos (Chegada e Carga Completa), Relatório de Portaria, Chamados do Jurídico e Autorização de Horas Extras (ASE).',
              'Permite testar e disparar abertura direta de rascunhos no Outlook via protocolo mailto.'
            ]
          },
          {
            titulo: 'Níveis de mercadoria & lead time',
            itens: [
              'Hierarquia dos 5 níveis de mercadorias SAP (`sup_niveis_mercadorias`) e associação direta a compradores responsáveis.',
              'Parametrização de prazos de transporte e lead time em dias úteis por estado de origem e transportadora parceira (`sup_prazos_transporte`).'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`port_vigilantes`, `config_envio_emails`, `sup_niveis_mercadorias`, `sup_grupos_comprador`, `sup_prazos_transporte`, `sup_transportadoras`.'
            ]
          }
        ]
      },
      {
        id: 'admin-apis',
        nome: 'Gestão de APIs & Inteligência Artificial',
        arquivo: 'src/components/admin/ApiManagement.tsx · src/lib/geminiApi.ts · src/lib/apiUsageApi.ts',
        secoes: [
          {
            titulo: 'Visão geral e arquitetura serverless',
            itens: [
              'Painel de monitoramento e auditoria de todas as Edge Functions do SISTEN (`gemini-generate`, `converter-markdown`, `extrair-cotacao`).',
              'Execução segura de chamadas de inteligência artificial através de proxy na Edge Function, mantendo chaves de API restritas ao ambiente Supabase Secrets.'
            ]
          },
          {
            titulo: 'Auditoria de consumo e custos por usuário',
            itens: [
              'Rastreia métricas de latência em milissegundos, taxa de sucesso/erro e volume de tokens processados.',
              'Identifica nominalmente qual usuário/sessão gerou cada requisição para auditoria de custos e prevenção de abuso.'
            ]
          },
          {
            titulo: 'Playground de teste e diagnósticos',
            itens: [
              'Ambiente interativo para testar prompts, avaliar payloads JSON de retorno e checar o status operacional das chaves Gemini e OCR em tempo real.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`api_usage_logs`, `ia_prompts`; Edge Functions Supabase.']
          }
        ]
      }
    ]
  },

  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'importacoes-sap',
    nome: 'Importações SAP (referência por rotina)',
    icone: 'UploadCloud',
    resumo:
      'Detalhamento de cada rotina de importação de planilha em src/db/localDb.ts — o que auditar quando algo "não bateu" depois de um import. Ver também "Mecânica comum de importação" em Conceitos Centrais.',
    paginas: [
      {
        id: 'import-me5a',
        nome: 'ME5A — Requisições de Compra',
        arquivo: 'localDb.importME5ARaw',
        secoes: [
          {
            titulo: 'Formato & chave',
            itens: [
              'Colunas obrigatórias: "Requisição de compra" e "Item ReqC" (item recebe zero-padding de 5 dígitos). Chave única: `ri = requisicao_de_compra + item_reqc`.',
              'Compara sempre com o estado atual buscado DIRETO do Supabase (não do cache local) — evita apagar `obs_comprador` de imports feitos por outro dispositivo/usuário.'
            ]
          },
          {
            titulo: 'Novo / atualizado / eliminado',
            itens: [
              'RI já existe → update (registra em `quantity_changes` se `qtd_solicitada` mudou). RI novo → insert; se não eliminado, entra em `new_ris` (com flag `is_new_rm`).',
              'RI do banco que NÃO apareceu no arquivo é marcado `presente_ultima_carga:false` (soft flag, não apaga fisicamente) e conta como eliminado.',
              '`codigo_de_eliminacao="X"` marca a linha como eliminada mas ela ainda é upsertada (não é rejeitada).'
            ]
          },
          {
            titulo: 'Tabela & log',
            itens: [
              'Upsert em `requisicoes` (`onConflict: ri`), lotes de 50.',
              'Log `import_logs` tipo "ME5A": inclui `quantity_changes`, `missing_ris`, `new_ris` (desde 2026-08-15) e `ignored_rows`.',
              'Linha ignorada quando `requisicao_de_compra`/`item_reqc` vêm vazios ou inválidos.'
            ]
          }
        ]
      },
      {
        id: 'import-zl0132',
        nome: 'ZL0132 — Pedidos de Compra (PO)',
        arquivo: 'localDb.importZL0132Raw / localDb.importPedidosForn',
        secoes: [
          {
            titulo: 'Formato & chave',
            itens: [
              'Colunas obrigatórias: `reqc` + pelo menos um entre `item`/`itm_liberacao`/`item_rc_cotacao`. Chave composta: `ri + "_" + doc_compra`.',
              'Coluna de eliminação (`eflag_e`) é buscada com tolerância a variações de nome (fallback varrendo as 10 primeiras colunas por um header contendo "ELIMIN"/"E"/"EFLAG").'
            ]
          },
          {
            titulo: 'Novo / atualizado / eliminado',
            itens: [
              '`Eflag_e === "L"` (excluído no SAP) → linha ignorada, mas o valor "L" ainda é gravado no campo (fica marcada, não é descartada por completo).',
              'Duplicata da mesma chave dentro do arquivo: mantém só a de `data_doc` mais recente.',
              'Não existe detecção de "sumiu do arquivo" para pedidos — `records_eliminated` sempre 0.'
            ]
          },
          {
            titulo: 'Tabela & log',
            itens: [
              'Upsert em `pedidosforn` (`onConflict: ri,doc_compra`). `importZL0132Raw` roda em lotes de 50; `importPedidosForn` (mesmo layout, usado no fluxo de Histórico de Fornecedores) busca o estado atual em lotes paralelos de 400 e faz upsert em lotes de 300.',
              'Efeito colateral: também atualiza `cidadeforn.estado_uf` a partir da coluna "Rg", só quando o valor bate com regex de UF (2 letras).',
              'Log `import_logs` tipo "ZL0132" ou "PEDIDOSFORN".'
            ]
          }
        ]
      },
      {
        id: 'import-contatos',
        nome: 'Contatos de Fornecedor',
        arquivo: 'localDb.importContatos',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Coluna obrigatória: "N° VENDOR" (`cod_vendor`, chave única). Telefone/e-mail passam por `normalizeMultiValue` (separa por `;`, `,`, `/`, quebra de linha, rejunta com `"; "`).',
              'Sempre tratado como upsert simples — não distingue insert de update de fato (`records_updated` sempre 0).',
              'Upsert em `contatos` (`onConflict: cod_vendor`), lotes de 50. Log tipo "CONTATOS".'
            ]
          }
        ]
      },
      {
        id: 'import-cidadeforn',
        nome: 'Cidade/Endereço de Fornecedor',
        arquivo: 'localDb.importCidadeForn',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Coluna obrigatória: "Fornecedor" (`forn_codigo`, chave única). `estado_uf` só é gravado se bater com regex de UF de 2 letras (evita sobrescrever com código numérico de fornecedor estrangeiro).',
              'Upsert em `cidadeforn` (`onConflict: forn_codigo`), lotes de 50, com fallback para insert puro se o upsert falhar (RLS/chave única). Log tipo "CIDADEFORN".'
            ]
          }
        ]
      },
      {
        id: 'import-zl0024',
        nome: 'ZL0024 — Posição de Estoque',
        arquivo: 'localDb.importZL0024Raw',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Coluna obrigatória: "Material". NÃO é incremental — é uma "foto" pontual: cada importação faz DELETE de tudo + INSERT do arquivo inteiro na tabela `estoque` (lotes de 500).',
              '`records_eliminated` no log = contagem anterior da tabela (o que foi substituído), não detecção linha a linha. Log tipo "ZL0024".'
            ]
          }
        ]
      },
      {
        id: 'import-fbl1n',
        nome: 'FBL1N — Contas a Pagar',
        arquivo: 'localDb.importFBL1NRaw, src/lib/fbl1n.ts',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Colunas obrigatórias: "Nº documento" e "Empresa". Também "foto" pontual: DELETE total + INSERT do arquivo inteiro em `fbl1n_c_pagar` (lotes de 500).',
              'Datas via `excelSerialToISO` (aceita serial Excel, ISO, ou BR dd/mm/yyyy). Números via `parseFbl1nNumber` (formato BR, sinal negativo do SAP antes OU depois do número).',
              'Log tipo "FBL1N"; `records_eliminated` = contagem anterior da tabela.'
            ]
          }
        ]
      },
      {
        id: 'import-zl0170',
        nome: 'ZL0170 — Reconciliação Pedido x MIGO x MIRO',
        arquivo: 'localDb.importZL0170MiroRaw, src/lib/zl0170Miro.ts',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Colunas obrigatórias: "Nº Pedido" e "Itm". "Foto" pontual: DELETE total + INSERT do arquivo inteiro em `zl0170_miro` (lotes de 500).',
              'Planilha tem 45 colunas com cabeçalhos repetidos ("Moeda" 3x, "UMP" 2x, "Ano" 2x) — `ZL0170_COLUMNS` declara a ordem exata do export SAP para que `reconcileSchema` case cada ocorrência pela posição certa (ex.: a 1ª "Moeda" é `moeda_preco`, a 2ª é `moeda_valor_liquido`, a 3ª é `moeda_migo`).',
              'Uma linha por combinação Pedido/Item x Doc. MIRO — um mesmo item de pedido pode aparecer em várias linhas (uma por fatura recebida contra ele).',
              'É a única fonte que liga PO a fatura: FBL1N tem a coluna "Documento de compras" mapeada mas ela vem sempre vazia na extração usada. Para achar o Pedido de uma fatura FBL1N, junta por `numero_doc_contabil` (= `numero_documento` do FBL1N) ou por `doc_miro`.',
              'Log tipo "ZL0170"; `records_eliminated` = contagem anterior da tabela.'
            ]
          }
        ]
      },
      {
        id: 'import-me3n',
        nome: 'ME3N / ME3M — Contratos',
        arquivo: 'localDb.importME3NRaw (importME3MRaw é alias)',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Coluna obrigatória: "Documento de compras" (sem alias de fallback). Chave composta: `documento_compras + "||" + item`.',
              'Único fluxo com tolerância extra de nomes de coluna por alias textual (datas de vigência aceitam várias variações de escrita).',
              'RI ausente no arquivo é só CONTABILIZADO como eliminado no log — nada é apagado do banco (para não quebrar a referência de `contratos_detalhes`, que é uma tabela separada amarrada por `documento_compras`).',
              'Tenta gravar em `me3n_contratos`; se a tabela não existir, cai automaticamente para `me3m_contratos` (fallback transparente). Log sempre tipo "ME3N", mesmo no fallback.'
            ]
          }
        ]
      },
      {
        id: 'import-me2l',
        nome: 'ME2L — Pedidos de Compra',
        arquivo: 'localDb.importME2LRaw',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Única coluna obrigatória: "Documento de compras" — linha sem ela é ignorada e listada em `ignored_rows`.',
              '"Nº acompanhamento" NÃO é chave de linha, apesar do nome sugerir um identificador único: no relatório real ela vem em branco na grande maioria das linhas e só aparece preenchida (com o texto "ADMIN", não um número) numa fração pequena. A primeira versão desta importação assumiu por engano que era chave única de deduplicação — isso colapsou ~1940 linhas em 1 e gerou erro 500 do Postgres ("ON CONFLICT DO UPDATE command cannot affect row a second time") quando várias linhas com a mesma chave apareciam no mesmo lote.',
              'Por não existir número de item de PO nem qualquer chave de linha confiável na planilha, a importação é por SUBSTITUIÇÃO TOTAL (delete + insert do arquivo inteiro), igual ao ZL0170/FBL1N — não por upsert incremental.',
              'Números em formato brasileiro (ex.: "2.400,000", "10.519,88") são convertidos com `parseMb51Number` (`src/lib/mb51.ts`), não com `Number()` puro — a planilha SAP mistura texto formatado e número nativo do Excel conforme a exportação.',
              'Log sempre tipo "ME2L". Dataset de versão bumped como `pedidos_me2l`.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`sap_me2l_pedido`.']
          }
        ]
      },
      {
        id: 'import-tabela-frete',
        nome: 'Tabela de Frete',
        arquivo: 'localDb.importTabelaFreteRaw',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Não é planilha SAP — é tarifário comercial. Única regra de rejeição: linha sem Origem E sem Destino simultaneamente.',
              'Substituição total: DELETE + INSERT do arquivo inteiro em `tabela_frete`, lotes de 50. `records_eliminated` não é contado (fica 0). Log tipo "TABELA_FRETE".'
            ]
          }
        ]
      },
      {
        id: 'import-mb51',
        nome: 'MB51 — Movimentação de Estoque',
        arquivo: 'localDb.importMB51Raw, src/lib/mb51.ts',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Coluna obrigatória: "Doc.material". Tabela no Supabase: `mb51_mov_estoque`. Mapeia 26 colunas incluindo quantidades, montantes, datas, PEP e tipo de movimento.',
              'Chave única composta (`chave_unica`): `[doc_material, item, data_lancamento, hora_registro, tipo_movimento, material, qtd_um_registro, montante_mi, deposito, elemento_pep, referencia]`.',
              'Suporta dois modos de carga configuráveis no card: 1) "Apenas Novos / Upsert" (onConflict: chave_unica) preservando movimentações anteriores; 2) "Substituir Tudo" (DELETE total + INSERT em lotes de 500).',
              'Log tipo "MB51" gravado na tabela `import_logs`.'
            ]
          }
        ]
      },
      {
        id: 'import-materiais',
        nome: 'ZL0169 / ZL0162 — Catálogo de Materiais',
        arquivo: 'localDb.importMaterials (ZL0169), localDb.importZL0162 (ZL0162)',
        secoes: [
          {
            titulo: '⚠️ Nota sobre a RPC não usada',
            itens: [
              'Existe a função SQL `db/sql/functions/importar_materiais_zl0169.sql` (RPC `importar_materiais_zl0169`), mas ela NÃO é chamada em lugar nenhum do frontend atual. O fluxo real (`localDb.importMaterials`) faz upsert direto via `supabase.from("sap_zl0169_162_catalogo").upsert(...)`, sem passar pela RPC — provavelmente resquício de versão anterior ou reservada para script externo.'
            ]
          },
          {
            titulo: 'ZL0169 — cadastro mestre',
            itens: [
              'Colunas obrigatórias: "Material" e a descrição breve do material (texto técnico agora opcional). Detecção da coluna de descrição é tolerante (`findMaterialDescriptionIndex`): tenta nomes canônicos exatos, depois qualquer coluna contendo "txtbreve"/"textobreve", depois um fallback genérico que evita confundir com "Descrição do Grupo" e afins.',
              '`company` fora de TEN2/AG/AMBAS cai para default TEN2 (não rejeita a linha). `status_sap` calculado como "Obsoleto" se `status_geral` ou `status_centro` = "Z1".',
              'Duplicado por `material_code` no mesmo arquivo: a ÚLTIMA ocorrência prevalece. Upsert (`onConflict: material_code`) preserva `id`/`created_at`/`technical_text` já existentes quando a nova linha não os traz.',
              'Sanitização de texto técnico (`sanitizeTechnicalText`): textos longos truncados pelo grid ALV do SAP GUI com artefatos de codificação/mojibake (ex: "旰掳籷" ou caracteres CJK) são automaticamente normalizados e substituídos por "..." tanto na ingestão de ZL0169 quanto ZL0162.'
            ]
          },
          {
            titulo: 'ZL0162 — texto técnico longo',
            itens: [
              'Colunas obrigatórias: "Material" e "Texto longo do material". É UPDATE-ONLY (não cria material novo) — material não encontrado só é contabilizado em `notFound`, não gera erro.',
              'Duplicado no arquivo com texto vazio NÃO apaga um texto já capturado de uma ocorrência anterior do mesmo material.',
              'Sanitiza automaticamente caracteres corrompidos de truncamento ALV antes de gravar.',
              'Usa a RPC `atualizar_textos_tecnicos_zl0162` (essa sim é chamada de fato).'
            ]
          }
        ]
      },
      {
        id: 'import-bahiasul',
        nome: 'Bahia Sul — Entregas e CTe de Compras',
        arquivo: 'localDb.importBahiaSulRaw, src/lib/bahiasul.ts, src/components/frete/BahiaSulAnalyticsPanel.tsx',
        secoes: [
          {
            titulo: 'Formato, chave e tabela',
            itens: [
              'Planilha de CTe da transportadora Bahia Sul com base de dados das entregas das compras da TEN.',
              'Tabela no Supabase: `sup_bahiasul_entregas`. Mapeia 29 colunas incluindo dados do CTe (CTO_FILIAL, CTO_SERIE, CTO_NUMERO), datas de emissão, previsão e chegada/entrega, dados de remetente/destinatário, pesos e valores.',
              'Chave única composta (`chave_unica`): `CTO_FILIAL_CTO_SERIE_CTO_NUMERO` (ex: `BHZ_1_42383`), permitindo reimportações com atualização de status operacionais sem duplicar registros.',
              'Upsert em lotes de 300 registros com cálculo de SLA e vínculo com pedidos SAP e notas fiscais.'
            ]
          },
          {
            titulo: 'Acompanhamento & Análise no Estimador de Frete',
            itens: [
              'Página Estimador de Frete organizada em duas janelas: 1) Janela Inicial de Acompanhamento & Análise das entregas Bahia Sul (KPIs, filtros, cruzamento com PO SAP, detalhes e upload rápido); 2) Janela do Simulador & Calculadora de frete fracionado/dedicado.',
              'Cruzamento inteligente por número de PO SAP (`nro_pedido` vs `documento_compra`) com exibição de fornecedor, valor em BRL e data do pedido, além de permitir vinculação manual direta na interface.'
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'portaria',
    nome: 'Portaria & Segurança Patrimonial',
    icone: 'Shield',
    resumo: 'Hub operacional e 6 formulários de controle de acessos de veículos, visitantes, transportes, carretas de chapas, ferramentas de terceiros, passagem de plantão e listas de presença de briefing de segurança.',
    paginas: [
      {
        id: 'portaria-hub',
        nome: 'Hub Geral da Portaria & Métricas em Tempo Real',
        arquivo: 'src/views/portaria/PortariaHub.tsx · src/components/portaria/PortariaMetricsBar.tsx',
        secoes: [
          {
            titulo: 'Visão geral e painel operacional',
            itens: [
              'Centraliza os 6 formulários operacionais de controle de acesso e segurança patrimonial da fábrica.',
              'Barra de métricas ao vivo com atualização automática a cada 15 segundos: contagem de plantões abertos, relatórios abertos, transportes no pátio, ferramentas de terceiros sob custódia, carretas ativas e briefings realizados no dia.',
              'Acesso rápido aos formulários com indicação de pendências e contadores instantâneos.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`port_passagem_plantao`, `port_relatorio_portaria`, `port_registro_transportes`, `port_controle_equipamentos`, `port_controle_carretas`, `port_briefing_sessoes`.'
            ]
          }
        ]
      },
      {
        id: 'portaria-passagem',
        nome: 'Passagem de Plantão & Custódia de Segurança (FRM.SGP-0010)',
        arquivo: 'src/views/portaria/PortariaPassagemPlantao.tsx',
        secoes: [
          {
            titulo: 'Transferência de turno e custódia patrimonial',
            itens: [
              'Formaliza a transição de posto entre a equipe de vigilância que sai e a equipe que assume o plantão (diurno ou noturno).',
              'Conferência obrigatória dos materiais patrimoniais da guarita: rádios transmissores (HT), celulares corporativos de ronda, lanternas táticas, detectores de metais, chaves de veículos da frota e chaves mestras de prédios.',
              'Registro de ocorrências em andamento, veículos que pernoitam no pátio e pendências a serem acompanhadas pelo próximo turno.',
              'Termo declaratório de responsabilidade assinado digitalmente por ambos os vigilantes.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`port_passagem_plantao`, `port_passagem_materiais`, `port_vigilantes`.']
          }
        ]
      },
      {
        id: 'portaria-relatorio',
        nome: 'Relatório de Portaria e Ocorrências (FRM.SGP-0010)',
        arquivo: 'src/views/portaria/PortariaRelatorio.tsx',
        secoes: [
          {
            titulo: 'Regras de lançamento e tipos de ocorrência',
            itens: [
              'Suporta 6 tipos de registro: Entrada de Veículo, Entrada de Visitante, Saída de Colaborador, Ronda Patrimonial, Ocorrência/Incidente e Outro Registro.',
              'Conversão automática para maiúsculas em todos os campos de texto.',
              'Seleção obrigatória do vigilante responsável a cada novo registro lançado.',
              'Compressão automática de imagens anexadas (câmera ou galeria) antes do upload.'
            ]
          },
          {
            titulo: 'Saída de colaboradores (integração com rh_pessoas)',
            itens: [
              'Autocompletar inteligente por Nome ou Matrícula/Registro conectado à tabela `rh_pessoas`.',
              'Preenchimento automático do nome, matrícula, cargo/função e vínculo com a empresa TEN.',
              'Chips de clique rápido para motivos frequentes de saída (Consulta Médica, Serviço Externo, Almoço, etc.).',
              'Campo obrigatório para responsável que autorizou a saída e registro de horário de retorno.'
            ]
          },
          {
            titulo: 'Validação de briefing de segurança (validade: 6 meses)',
            itens: [
              'Validade estrita de 6 meses (180 dias) para treinamentos de integração/briefing.',
              'Botão "Checar Briefing" individual por visitante e botão geral "Checar Validade de Todos".',
              'Exibição visual da data do último treinamento e contagem de dias restantes ou expirados diretamente na interface.',
              'Ativação automática e obrigatória de "Fará Briefing" se qualquer visitante estiver vencido (>6 meses) ou sem histórico.',
              'Marcação opcional caso todos os visitantes estejam com o treinamento em dia.'
            ]
          }
        ]
      },
      {
        id: 'portaria-transportes',
        nome: 'Registro de Chegada de Transportes (FRM.SGP-0009)',
        arquivo: 'src/views/portaria/PortariaTransportes.tsx',
        secoes: [
          {
            titulo: 'Controle de entrada e saída de veículos de transporte',
            itens: [
              'Registro de ônibus, micro-ônibus, vans, automóveis executivos e utilitários que transportam colaboradores e terceirizados para os turnos da fábrica.',
              'Campos controlados: placa do veículo, transportadora contratada, nome do motorista, turno de atendimento, horário exato de chegada, horário de liberação/saída e número total de passageiros.',
              'Integração direta com o cadastro de rotas de transporte gerenciado pelo módulo Facilities.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`port_registro_transportes`, `port_vigilantes`, `fac_rotas`.']
          }
        ]
      },
      {
        id: 'portaria-equipamentos',
        nome: 'Controle de Equipamentos e Ferramentas de Terceiros (FRM.SGP-0011)',
        arquivo: 'src/views/portaria/PortariaEquipamentos.tsx',
        secoes: [
          {
            titulo: 'Entrada e devolução de ferramental',
            itens: [
              'Controle patrimonial rigoroso para entrada de máquinas de solda, lixadeiras, geradores, instrumentos de medição e caixas de ferramentas trazidas por prestadores de serviço.',
              'Registro de empresa prestadora, responsável pelo porte, nota fiscal de remessa ou documento de propriedade, número de série e descrição técnica.',
              'Anexo obrigatório de fotos dos equipamentos comprimidas via `comprimirImagemUpload` antes do envio ao storage.',
              'Baixa no momento da saída com conferência item a item para evitar extravio ou saída não autorizada de ativos.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`port_controle_equipamentos`, `port_controle_equipamentos_fotos`, `port_vigilantes`; bucket privado de fotos.']
          }
        ]
      },
      {
        id: 'portaria-carretas',
        nome: 'Controle de Chegada e Saída de Carretas de Chapas (FRM.SGP-0020)',
        arquivo: 'src/views/portaria/PortariaCarretas.tsx',
        secoes: [
          {
            titulo: 'Recebimento de aço e chapas pesadas',
            itens: [
              'Acompanhamento do fluxo de carretas dedicadas ao fornecimento de chapas de aço para caldeiraria e produção de torres eólicas.',
              'Registro detalhado: transportadora, placas do cavalo e semirreboque, CPF e nome do motorista, número da Nota Fiscal e peso líquido/bruto faturado.',
              'Cronometria das etapas no pátio: registro de horários de chegada na guarita, entrada no pátio fabril, início e término do descarregamento pela ponte rolante e saída do veículo.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`port_controle_carretas`, `port_vigilantes`.']
          }
        ]
      },
      {
        id: 'portaria-briefing',
        nome: 'Briefing de Segurança & Lista de Presença (FRM.SGP-0013)',
        arquivo: 'src/views/portaria/PortariaBriefing.tsx',
        secoes: [
          {
            titulo: 'Coleta de assinaturas e finalização',
            itens: [
              'Geração automática de sessões de briefing a partir dos lançamentos de ocorrências com "Fará Briefing" ativo.',
              'Modal de assinatura digital via canvas com registro de horário exato e finalização automática ao colher 100% das assinaturas.',
              'Consulta rápida por CPF para validação de visitantes na guarita.'
            ]
          },
          {
            titulo: 'Exportação em PDF individual e consolidado',
            itens: [
              'Suporte à multi-seleção de sessões na listagem.',
              'Exportação em PDF consolidado com cada turma em página A4 dedicada.',
              'Renderização visual das assinaturas digitais colhidas dentro do quadro de presença do PDF oficial.'
            ]
          }
        ]
      }
    ]
  },
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'logistica',
    nome: 'Logística & Expedição',
    icone: 'Truck',
    resumo: 'Controle operacional de expedição e carregamento de tramos de torres eólicas, marcação de horários nas etapas, fotos comprobatórias com compressão, salvamento contínuo em segundo plano (auto-save) e disparo de notificações por e-mail.',
    paginas: [
      {
        id: 'logistica-expedicao',
        nome: 'Carregamento de Tramos & Expedição (FRM.LOG-0001)',
        arquivo: 'src/views/LogisticaExpedicao.tsx · src/lib/expedicaoApi.ts · src/lib/expedicaoEmail.ts',
        secoes: [
          {
            titulo: 'Três etapas operacionais e UX de campo',
            itens: [
              'Desenhado para operação móvel (smartphones e tablets) no pátio e guarita em três momentos distintos do dia: 1) Chegada na Portaria; 2) Entrada no Pátio; 3) Expedição/Saída da Carga.',
              'Campos de data e hora individuais por etapa na tabela `expedicao_tramos`, acompanhados de botões rápidos "Hoje" e "Agora".',
              'Diálogo modal de confirmação para alteração ou limpeza de horários já preenchidos, prevenindo toques acidentais na tela sensível ao toque.',
              'Design mobile-first com cards recolhíveis por tramo (T1 a T5), campos de placa ampliados e câmera traseira integrada (`capture="environment"`).'
            ]
          },
          {
            titulo: 'Fotos comprobatórias e compressão obrigatória',
            itens: [
              'Registro fotográfico obrigatório de cada tramo e amarração de carga antes da liberação final.',
              'Todas as imagens passam por compressão automática via `comprimirImagemUpload` (máx. 1600px, JPEG 0.82) antes de subir para o bucket privado `expedicao-fotos`, economizando pacote de dados e tráfego de rede no pátio.'
            ]
          },
          {
            titulo: 'Auto-save contínuo em segundo plano',
            itens: [
              'Salvamento automático contínuo (debounce de 800ms) a cada alteração de campo, com indicador visual de estado ("Salvando rascunho...", "Rascunho salvo").',
              'Elimina o risco de perda de apontamentos caso a página seja recarregada ou a conexão sofra instabilidade.'
            ]
          },
          {
            titulo: 'Comunicação por e-mail (aviso parcial e fechamento)',
            itens: [
              'Botão "Enviar chegada por e-mail" com animação pulsante (`animate-pulse`) assim que a portaria é preenchida, disparando o rascunho de notificação prévia.',
              'Fechamento de expedição: valida se todos os tramos do veículo possuem o horário de expedição preenchido para liberar o envio final.',
              'Gera corpo de e-mail estruturado via protocolo mailto ou integração com Outlook, contendo dados completos do motorista, veículo e links de fotos com URL assinada válida por 90 dias.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`expedicao_carregamentos`, `expedicao_tramos`, `expedicao_fotos`, `expedicao_logs_envio`; bucket privado `expedicao-fotos`.'
            ]
          }
        ]
      }
    ]
  },
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'rh',
    nome: 'RH & Departamento Pessoal',
    icone: 'UserCog',
    resumo: 'Gestão de pessoas, jornadas e turnos, setores da fábrica, rotas de transporte fretado, autorizações de serviços extraordinários (ASE - Hora Extra) e relatórios gerenciais consolidados.',
    paginas: [
      {
        id: 'rh-hub',
        nome: 'Hub Central do RH',
        arquivo: 'src/views/rh/RhHome.tsx',
        secoes: [
          {
            titulo: 'Estrutura e controle de acesso',
            itens: [
              'Painel de entrada do módulo RH para acesso às tabelas mestre (Colaboradores, Setores, Turnos, Rotas, Percentuais de HE) e relatórios.',
              'Acesso estrito a usuários administradores e colaboradores pertencentes ao Setor de RH (`sector_id = "1"`), com granularidade por subpermissão configurável em Módulos de Acesso.'
            ]
          }
        ]
      },
      {
        id: 'rh-ase',
        nome: 'Autorização de Serviços Extraordinários (ASE - FRM.RHU-0007)',
        arquivo: 'src/views/RhAseHoraExtra.tsx · src/lib/rhApi.ts · src/lib/codigosFormulario.ts',
        secoes: [
          {
            titulo: 'Código único e formatação',
            itens: [
              'Código identificador padronizado no formato `ASE-DDMMAA-SETOR-INDICE` (ex.: `ASE-090926-PROD-01`) com índice sequencial obrigatório de no mínimo dois dígitos por setor e data, gerado por `gerarProtocoloAse` em `src/lib/rhApi.ts`.'
            ]
          },
          {
            titulo: 'Lançamento de horas extras e validações',
            itens: [
              'Seleção de colaboradores ativos da tabela `rh_pessoas` com preenchimento automático de matrícula, cargo, setor e turno habitual.',
              'Cálculo automático de horas extras diurnas, noturnas e adicionais conforme parametrização de percentuais vigentes (`rh_percentuais_he`).',
              'Apontamento obrigatório da justificativa operacional, necessidade de transporte fretado extra (com rota associada) e fornecimento de refeição/lanche.'
            ]
          },
          {
            titulo: 'Governança e permissões',
            itens: [
              'Usuários comuns enxergam somente as ASEs de sua própria autoria. Administradores, gestores e usuários com a permissão `rh_ase_ver_todas` visualizam todas as solicitações da fábrica.',
              'Exportação oficial da ASE em PDF formatado para assinatura e arquivo do Departamento Pessoal.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`rh_ase_solicitacoes`, `rh_ase_itens`, `rh_pessoas`, `rh_setores`, `rh_turnos`, `rh_percentuais_he`, `rh_rotas`.'
            ]
          }
        ]
      },
      {
        id: 'rh-ase-relatorio',
        nome: 'Relatório Gerencial de Horas Extras (ASE)',
        arquivo: 'src/views/rh/RhAseRelatorio.tsx · src/lib/aseRelatorio.ts',
        secoes: [
          {
            titulo: 'Indicadores e consolidação',
            itens: [
              'Painel analítico para gestão de custos com serviços extraordinários por centro de custo, setor e período.',
              'Totalizador de horas extras 50%, 60%, 100%, adicional noturno e contagem de refeições e vagas de transporte demandadas.',
              'Exportação consolidada em planilha para integração com sistemas de folha de pagamento.'
            ]
          }
        ]
      },
      {
        id: 'rh-cadastros',
        nome: 'Tabelas Mestre de RH (Colaboradores, Turnos, Setores e Rotas)',
        arquivo: 'src/views/rh/RhColaboradores.tsx · RhTurnos.tsx · RhSetores.tsx · RhPercentualHE.tsx',
        secoes: [
          {
            titulo: 'Gestão cadastral',
            itens: [
              'Colaboradores (`rh_pessoas`): cadastro completo com matrícula, nome, cargo, status ativo/inativo e suporte a importação em lote via planilha com upsert automático.',
              'Turnos (`rh_turnos`): jornadas diurnas, noturnas e revezamentos, horários de início, término e intervalos de refeição.',
              'Setores (`rh_setores`): cadastro de áreas produtivas e de apoio administrativo.',
              'Percentuais de HE (`rh_percentuais_he`): faixas adicionais para dias úteis, sábados, domingos e feriados nacionais/locais.'
            ]
          }
        ]
      }
    ]
  },
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'ssma',
    nome: 'SSMA — Saúde, Segurança & Meio Ambiente',
    icone: 'ShieldAlert',
    resumo: 'Registro de Identificação de Desvio (RID), classificação de riscos comportamentais e condições inseguras, evidências fotográficas, tratativas preventivas e acompanhamento da pirâmide de segurança.',
    paginas: [
      {
        id: 'ssma-hub',
        nome: 'Hub SSMA & Pirâmide de Segurança',
        arquivo: 'src/views/ssma/SsmaHub.tsx',
        secoes: [
          {
            titulo: 'Visão preventiva',
            itens: [
              'Acompanhamento estatístico dos desvios reportados na fábrica por setor, tipo e grau de severidade.',
              'Gráfico de pirâmide de desvios, taxa de resolução de ações corretivas e indicadores de segurança proativa.'
            ]
          }
        ]
      },
      {
        id: 'ssma-rid',
        nome: 'Registro de Identificação de Desvio (RID - FRM.SSMA-0001)',
        arquivo: 'src/views/ssma/SsmaRidView.tsx · src/lib/ssmaApi.ts · src/components/ssma/SsmaRidForm.tsx',
        secoes: [
          {
            titulo: 'Identificação e código do registro',
            itens: [
              'Código padronizado `RID-DDMMYY-INDICE` gerado automaticamente a partir da data de ocorrência e índice sequencial mensal via `codigosFormulario.ts`.'
            ]
          },
          {
            titulo: 'Classificação do desvio e severidade',
            itens: [
              'Tipificação estruturada: Desvio Comportamental (ato inseguro do colaborador) ou Condição Insegura (instalação, máquina, EPI ou ambiente inadequado).',
              'Grau de severidade: Crítico, Alto, Médio e Baixo, com direcionamento prioritário aos responsáveis pelo setor.',
              'Setor do desvio selecionado a partir da lista oficial da fábrica (Produção, Manutenção, Almoxarifado, Suprimentos, SSMA, Facilities, etc.).'
            ]
          },
          {
            titulo: 'Fotos e compressão obrigatória',
            itens: [
              'Upload de fotos de evidência do desvio (antes e depois da intervenção) com passagem obrigatória por `comprimirImagemUpload` antes do envio ao bucket `ssma-desvios`.'
            ]
          },
          {
            titulo: 'Ações corretivas e governança',
            itens: [
              'Registro da ação imediata aplicada no ato do desvio e recomendações de melhorias estruturais.',
              'Regra de edição: qualquer colaborador pode abrir e consultar RIDs; a edição é permitida ao criador do registro e administradores com a permissão `ssma_rid_editar_todas`.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`ssma_desvios`, `ssma_desvio_fotos`, `ssma_form_config`; bucket privado `ssma-desvios`.'
            ]
          }
        ]
      }
    ]
  },
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'facilities',
    nome: 'Facilities',
    icone: 'Building2',
    resumo: 'Gestão patrimonial e predial da fábrica TEN, rotas de transporte de funcionários, inventário de equipamentos da vigilância privada e catálogo de serviços prediais.',
    paginas: [
      {
        id: 'facilities-hub',
        nome: 'Hub de Facilities',
        arquivo: 'src/views/facilities/FacilitiesHome.tsx',
        secoes: [
          {
            titulo: 'Visão geral e controle de acesso',
            itens: [
              'Centralizador de gestão predial, infraestrutura e apoio operacional da fábrica.',
              'Acesso restrito a administradores e ao gestor responsável de Facilities (`isUserAdriano`), com controle de permissão por tela em `lib/pages.ts`.'
            ]
          }
        ]
      },
      {
        id: 'facilities-rotas',
        nome: 'Cadastro de Rotas de Transporte',
        arquivo: 'src/views/facilities/FacilitiesRotas.tsx · src/views/facilities/facilitiesRotasExport.ts · src/lib/facilitiesApi.ts · src/lib/rhApi.ts',
        secoes: [
          {
            titulo: 'Gestão de transporte fretado',
            itens: [
              'Mapeamento de itinerários de ônibus e vans para transporte de colaboradores das cidades e bairros vizinhos até a fábrica.',
              'Cadastro de colaboradores, pontos de embarque, horários, contato e rotas.',
              'Exportação das rotas cadastradas (total ou filtradas) para planilha Excel (.xlsx), com largura otimizada de colunas e ação em lote para exportar registros selecionados.',
              'Alimenta os seletores de rotas utilizados no formulário de ASE (Horas Extras) e no registro de transportes da portaria.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`rh_rotas`.']
          }
        ]
      },
      {
        id: 'facilities-materiais',
        nome: 'Materiais e Equipamentos da Vigilância',
        arquivo: 'src/views/facilities/FacilitiesMateriais.tsx',
        secoes: [
          {
            titulo: 'Custódia e ativos de segurança',
            itens: [
              'Inventário mestre de materiais entregues à empresa terceirizada de segurança patrimonial: rádios comunicadores HT, lanternas recarregáveis, detectores portáteis e coletes.',
              'Controle de números de série, estado de conservação e localização na guarita ou rondas.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`fac_materiais_vigilancia`.']
          }
        ]
      },
      {
        id: 'facilities-servicos',
        nome: 'Lista de Serviços Prediais',
        arquivo: 'src/views/facilities/FacilitiesServicos.tsx',
        secoes: [
          {
            titulo: 'Catálogo de prestação de serviços',
            itens: [
              'Catálogo de contratos de manutenção predial civil, limpeza e conservação, jardinagem, controle de pragas e manutenção de climatização/ar condicionado.'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: ['`fac_servicos`.']
          }
        ]
      }
    ]
  },
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'demandas',
    nome: 'Demandas & Tarefas',
    icone: 'KanbanSquare',
    resumo:
      'Módulo de gestão de demandas e tarefas no estilo Planner/Trello, organizado por quadros setoriais com suporte a múltiplos modos de visualização (Kanban, Grade e Calendário), governança de acesso por setor e central de tarefas pessoais.',
    paginas: [
      {
        id: 'demandas-workspace',
        nome: 'Workspace de Demandas',
        arquivo: 'src/views/demandas/DemandasWorkspace.tsx · src/lib/demandasApi.ts · src/lib/demandasAcesso.ts',
        secoes: [
          {
            titulo: 'Visualizações e operação',
            itens: [
              'Três modos de exibição integrados: Quadro Kanban (drag-and-drop de tarefas entre buckets), Grade (tabela dinâmica com ordenação e filtros rápidos) e Calendário (visão mensal dos prazos com badges de status).',
              'Gestão de buckets por quadro: adição, renomeação, ordenação e cores temáticas personalizadas (Slate, Azul, Verde, Âmbar, Roxo, Rosa, Vermelho).',
              'Tarefas completas: título, descrição detalhada, prioridade (Urgente, Alta, Média, Baixa), status (Não iniciada, Em andamento, Concluída), datas de início e entrega, múltiplos responsáveis, etiquetas coloridas e checklists interativos com barra de progresso.',
              'Comentários e auditoria: histórico detalhado de alterações (status, prioridade, prazos) e comentários colaborativos com registro de autor e data/hora.'
            ]
          },
          {
            titulo: 'Governança e controle de acesso',
            itens: [
              'Visibilidade de quadros definida por setor (`sector_id`): colaboradores visualizam por padrão os quadros do seu setor de lotação.',
              'Compartilhamento intersetorial: quadros podem ter setores adicionais autorizados via array `setores_compartilhados`.',
              'Permissão ampliada para gestores: o administrador pode atribuir setores adicionais de visualização de demandas no cadastro do usuário via Governança (`profiles.demandas_setores_ids`). Administradores (`admin`) têm acesso global irrestrito a todos os quadros.',
              'Regras de edição: criador do quadro, administradores e gestores autorizados podem configurar o quadro (editar nome, setores compartilhados, buckets e excluir).'
            ]
          },
          {
            titulo: 'Tabelas do banco (Supabase)',
            itens: [
              '`dem_quadros` (quadros setoriais, setor dono e setores compartilhados).',
              '`dem_buckets` (colunas do quadro, ordem e cor temática).',
              '`dem_tarefas` (tarefas, bucket, datas, prioridade, status, checklist e responsáveis).',
              '`dem_comentarios` (discussões da tarefa).',
              '`dem_historico` (trilha de auditoria das mudanças na tarefa).'
            ]
          }
        ]
      },
      {
        id: 'demandas-minhas',
        nome: 'Minhas Tarefas',
        arquivo: 'src/views/demandas/DemandasMinhas.tsx',
        secoes: [
          {
            titulo: 'Central do colaborador',
            itens: [
              'Painel consolidado com todas as tarefas atribuídas ao usuário logado em todos os quadros acessíveis.',
              'Filtros por status (Pendentes, Concluídas, Todas) e busca textual por título e nome do quadro.',
              'Indicadores de atraso e vencimento com badges destacados em vermelho quando a data de entrega expirou.',
              'Conclusão rápida com checkbox de 1 clique diretamente na linha da tarefa, atualizando instantaneamente o status para "concluida" no Supabase.'
            ]
          }
        ]
      }
    ]
  }
];
