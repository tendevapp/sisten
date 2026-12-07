import { describe, it, expect } from 'vitest';
import {
  canAccessPage,
  canAccessFormGroup,
  canAccessForm,
  isUserVisualizador,
  userBelongsToSector,
  canViewAllAse,
  canEditDesvioRid,
  canDeleteDesvioRid,
  canValidarKaizen,
  canGerenciarTreinamentos,
  canCancelarFichaEpi,
  tituloAba,
  TITULO_APP,
  FORMULARIO_SUBPERMISSOES,
  FORMULARIOS_DETALHADOS,
  getPageGroups,
  GROUP_ORDER,
  PAGES,
} from './pages';
import type { Profile } from '../types';

function mockUser(overrides: Partial<Profile> & { setor_id?: string } = {}): Profile {
  const sectorId = overrides.sector_id || overrides.setor_id || 'sec-1';
  return {
    id: 'usr-1',
    name: 'Usuario Teste',
    email: 'teste@sisten.com',
    roles: ['requisitante'],
    sector_id: sectorId,
    setor_id: sectorId,
    ativo: true,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    ...overrides,
  } as Profile;
}

describe('pages.ts - Controle de Acesso', () => {
  it.each(['form_ssma_ronda', 'form_ssma_oc'])('aplica a %s a permissão individual da Segurança e libera administradores ativos de qualquer setor', id => {
    const seguranca = mockUser({ status: 'ativo', sector_id: '13', page_access: { form_ssma_isp: false } });
    const outroSetor = mockUser({ status: 'ativo', sector_id: '5', page_access: { [id]: true } });
    const admin = mockUser({ status: 'ativo', roles: ['admin'], page_access: { formularios: false, [id]: false } });
    expect(canAccessFormGroup(seguranca, 'ssma')).toBe(true);
    expect(canAccessForm(seguranca, id)).toBe(true);
    expect(canAccessForm({ ...seguranca, page_access: { [id]: false } }, id)).toBe(false);
    expect(canAccessPage(outroSetor, id)).toBe(false);
    expect(canAccessPage(admin, id)).toBe(true);
    expect(canAccessForm({ ...admin, status: 'inativo' }, id)).toBe(false);
  });
  it('restringe o ISP ao setor Segurança, inclusive com permissões individuais e do grupo', () => {
    const seguranca = mockUser({ status: 'ativo', sector_id: '13' });
    expect(canAccessFormGroup(seguranca, 'ssma')).toBe(true);
    expect(canAccessForm(seguranca, 'form_ssma_isp')).toBe(true);
    expect(canAccessForm({ ...seguranca, status: 'inativo' }, 'form_ssma_isp')).toBe(false);
    expect(canAccessForm({ ...seguranca, page_access: { form_ssma_isp: false } }, 'form_ssma_isp')).toBe(false);
    expect(canAccessForm({ ...seguranca, page_access: { form_ssma: false } }, 'form_ssma_isp')).toBe(false);
    expect(canAccessForm({ ...seguranca, sector_id: '12', page_access: { form_ssma: true, form_ssma_isp: true } }, 'form_ssma_isp')).toBe(false);
    const admin = mockUser({ status: 'ativo', sector_id: '5', roles: ['admin'] });
    expect(canAccessForm(admin, 'form_ssma_isp')).toBe(true);
    expect(canAccessPage(admin, 'form_ssma_isp')).toBe(true);
    expect(canAccessForm({ ...admin, status: 'inativo' }, 'form_ssma_isp')).toBe(false);
    expect(canAccessForm({ ...admin, page_access: { formularios: false, form_ssma_isp: false } }, 'form_ssma_isp')).toBe(true);
  });
  describe('canAccessPage', () => {
    it('deve liberar tudo para administradores', () => {
      const admin = mockUser({ roles: ['admin'] });
      expect(canAccessPage(admin, 'inicio')).toBe(true);
      expect(canAccessPage(admin, 'admin_usuarios')).toBe(true);
      expect(canAccessPage(admin, 'formularios')).toBe(true);
    });

    it('deve respeitar páginas de acesso universal (*)', () => {
      const user = mockUser({ roles: ['requisitante'] });
      expect(canAccessPage(user, 'inicio')).toBe(true);
      expect(canAccessPage(user, 'formularios')).toBe(true);
      expect(canAccessPage(user, 'materiais_busca')).toBe(true);
    });

    it('módulo Demandas é visível para qualquer usuário', () => {
      const user = mockUser({ roles: ['requisitante'] });
      expect(canAccessPage(user, 'demandas')).toBe(true);
      expect(canAccessPage(user, 'demandas_minhas')).toBe(true);
      const bloqueado = mockUser({ roles: ['requisitante'], page_access: { demandas: false } });
      expect(canAccessPage(bloqueado, 'demandas')).toBe(false);
    });

    it('deve respeitar restrições por role', () => {
      const user = mockUser({ roles: ['requisitante'] });
      expect(canAccessPage(user, 'sol_aprovacoes')).toBe(false);

      const gestor = mockUser({ roles: ['gestor'] });
      expect(canAccessPage(gestor, 'sol_aprovacoes')).toBe(true);
    });

    it('deve priorizar overrides em page_access para páginas editáveis', () => {
      const userBloqueado = mockUser({
        roles: ['requisitante'],
        page_access: { formularios: false },
      });
      expect(canAccessPage(userBloqueado, 'formularios')).toBe(false);

      const userLiberado = mockUser({
        roles: ['requisitante'],
        page_access: { sol_aprovacoes: true },
      });
      expect(canAccessPage(userLiberado, 'sol_aprovacoes')).toBe(true);
    });

    it('não deve permitir override para páginas alwaysAdmin', () => {
      const userTentaAdmin = mockUser({
        roles: ['requisitante'],
        page_access: { admin_usuarios: true },
      });
      expect(canAccessPage(userTentaAdmin, 'admin_usuarios')).toBe(false);
    });

    it('módulo de facilities deve ser restrito exclusivamente a Adriano e admins', () => {
      const admin = mockUser({ roles: ['admin'] });
      expect(canAccessPage(admin, 'facilities')).toBe(true);
      expect(canAccessPage(admin, 'facilities_rotas')).toBe(true);
      expect(canAccessPage(admin, 'facilities_materiais')).toBe(true);
      expect(canAccessPage(admin, 'facilities_veiculos_leves')).toBe(true);

      const adriano = mockUser({
        name: 'ADRIANO DA SILVA COSTA OLIVEIRA',
        email: 'adriano.oliveira@ten.ind.br',
        roles: ['visualizador'],
        sector_id: '3',
      });
      expect(canAccessPage(adriano, 'facilities')).toBe(true);
      expect(canAccessPage(adriano, 'facilities_rotas')).toBe(true);
      expect(canAccessPage(adriano, 'facilities_materiais')).toBe(true);
      expect(canAccessPage(adriano, 'facilities_veiculos_leves')).toBe(true);

      const gestor = mockUser({ roles: ['gestor'] });
      expect(canAccessPage(gestor, 'facilities')).toBe(false);
      expect(canAccessPage(gestor, 'facilities_rotas')).toBe(false);
      expect(canAccessPage(gestor, 'facilities_materiais')).toBe(false);
      expect(canAccessPage(gestor, 'facilities_veiculos_leves')).toBe(false);

      const coord = mockUser({ roles: ['coordenador_suprimentos'] });
      expect(canAccessPage(coord, 'facilities')).toBe(false);
      expect(canAccessPage(coord, 'facilities_rotas')).toBe(false);
      expect(canAccessPage(coord, 'facilities_materiais')).toBe(false);

      const outro = mockUser({ roles: ['requisitante'] });
      expect(canAccessPage(outro, 'facilities')).toBe(false);
    });

    it('facilities aceita liberação manual da Gestão de Acessos para quem não é o Adriano', () => {
      const pagina = mockUser({ roles: ['requisitante'], page_access: { facilities_rotas: true } });
      expect(canAccessPage(pagina, 'facilities_rotas')).toBe(true);
      expect(canAccessPage(pagina, 'facilities_materiais')).toBe(false);

      // Liberar o hub abre o módulo inteiro, salvo bloqueio da página
      const hub = mockUser({ roles: ['requisitante'], page_access: { facilities: true, facilities_veiculos_leves: false } });
      expect(canAccessPage(hub, 'facilities')).toBe(true);
      expect(canAccessPage(hub, 'facilities_servicos')).toBe(true);
      expect(canAccessPage(hub, 'facilities_veiculos_leves')).toBe(false);

      const adrianoBloqueado = mockUser({
        email: 'adriano.oliveira@ten.ind.br',
        roles: ['visualizador'],
        page_access: { facilities_rotas: false },
      });
      expect(canAccessPage(adrianoBloqueado, 'facilities_rotas')).toBe(false);
      expect(canAccessPage(adrianoBloqueado, 'facilities_materiais')).toBe(true);
    });
  });

  describe('canAccessFormGroup - Subpermissões de Formulários', () => {
    it('deve liberar todos os grupos para admin', () => {
      const admin = mockUser({ roles: ['admin'] });
      expect(canAccessFormGroup(admin, 'portaria')).toBe(true);
      expect(canAccessFormGroup(admin, 'logistica')).toBe(true);
      expect(canAccessFormGroup(admin, 'rh')).toBe(true);
      expect(canAccessFormGroup(admin, 'almoxarifado')).toBe(true);
    });

    it('se o usuário não tem acesso a formulários, deve bloquear todos os grupos', () => {
      const userSemForm = mockUser({
        roles: ['requisitante'],
        page_access: { formularios: false },
      });
      expect(canAccessFormGroup(userSemForm, 'portaria')).toBe(false);
      expect(canAccessFormGroup(userSemForm, 'logistica')).toBe(false);
      expect(canAccessFormGroup(userSemForm, 'rh')).toBe(false);
      expect(canAccessFormGroup(userSemForm, 'almoxarifado')).toBe(false);
    });

    it('se selecionar formulários (padrão), deve mostrar grupos gerais e restringir rh e ssma por padrão', () => {
      const userComForm = mockUser({ roles: ['requisitante'] });
      expect(canAccessFormGroup(userComForm, 'portaria')).toBe(true);
      expect(canAccessFormGroup(userComForm, 'logistica')).toBe(true);
      expect(canAccessFormGroup(userComForm, 'almoxarifado')).toBe(true);
      // RH/ASE e SSMA nascem desmarcados para usuários comuns
      expect(canAccessFormGroup(userComForm, 'rh')).toBe(false);
      expect(canAccessFormGroup(userComForm, 'ssma')).toBe(false);

      const gestor = mockUser({ roles: ['gestor'] });
      expect(canAccessFormGroup(gestor, 'rh')).toBe(true);
      const admin = mockUser({ roles: ['admin'] });
      expect(canAccessFormGroup(admin, 'rh')).toBe(true);
      expect(canAccessFormGroup(admin, 'ssma')).toBe(true);

      // Com override do admin, o grupo SSMA é liberado
      const userComSsma = mockUser({ roles: ['requisitante'], page_access: { form_ssma: true } });
      expect(canAccessFormGroup(userComSsma, 'ssma')).toBe(true);
    });

    it('deve respeitar subpermissões específicas desmarcadas pelo admin', () => {
      const userPortariaApenas = mockUser({
        roles: ['requisitante'],
        page_access: {
          formularios: true,
          form_portaria: true,
          form_logistica: false,
          form_rh: false,
          form_almoxarifado: false,
        },
      });

      expect(canAccessFormGroup(userPortariaApenas, 'portaria')).toBe(true);
      expect(canAccessFormGroup(userPortariaApenas, 'logistica')).toBe(false);
      expect(canAccessFormGroup(userPortariaApenas, 'rh')).toBe(false);
      expect(canAccessFormGroup(userPortariaApenas, 'almoxarifado')).toBe(false);
    });

    it('deve manter compatibilidade com flag legada rh_ase_hora_extra', () => {
      const userLegado = mockUser({
        roles: ['requisitante'],
        page_access: {
          rh_ase_hora_extra: false,
        },
      });
      expect(canAccessFormGroup(userLegado, 'rh')).toBe(false);
      expect(canAccessFormGroup(userLegado, 'portaria')).toBe(true);
    });
  });

  describe('canViewAllAse - Visibilidade de ASEs', () => {
    it('deve liberar visão total para admin, gestor e coordenador_suprimentos por padrão', () => {
      const admin = mockUser({ roles: ['admin'] });
      const gestor = mockUser({ roles: ['gestor'] });
      const coord = mockUser({ roles: ['coordenador_suprimentos'] });
      expect(canViewAllAse(admin)).toBe(true);
      expect(canViewAllAse(gestor)).toBe(true);
      expect(canViewAllAse(coord)).toBe(true);
    });

    it('usuário comum (requisitante) deve ver apenas as próprias por padrão', () => {
      const requisitante = mockUser({ roles: ['requisitante'] });
      expect(canViewAllAse(requisitante)).toBe(false);
    });

    it('deve respeitar override explícito em page_access', () => {
      const requisitanteLiberado = mockUser({
        roles: ['requisitante'],
        page_access: { rh_ase_ver_todas: true },
      });
      expect(canViewAllAse(requisitanteLiberado)).toBe(true);

      const gestorRestrito = mockUser({
        roles: ['gestor'],
        page_access: { rh_ase_ver_todas: false },
      });
      expect(canViewAllAse(gestorRestrito)).toBe(false);
    });
  });

  describe('canEditDesvioRid & canDeleteDesvioRid - Permissões do RID SSMA', () => {
    const desvioOutro = { criado_por: 'outro-usr', matricula_informante: '99999' };
    const desvioMeu = { criado_por: 'usr-1', matricula_informante: '12345' };
    const desvioLegadoMeu = { criado_por: null, matricula_informante: '12345' };

    it('administrador pode editar e excluir qualquer RID', () => {
      const admin = mockUser({ roles: ['admin'] });
      expect(canEditDesvioRid(admin, desvioOutro)).toBe(true);
      expect(canDeleteDesvioRid(admin, desvioOutro)).toBe(true);
    });

    it('usuario comum pode editar e excluir apenas o proprio RID', () => {
      const user = mockUser({ id: 'usr-1', matricula: '12345' });
      // Proprio
      expect(canEditDesvioRid(user, desvioMeu)).toBe(true);
      expect(canDeleteDesvioRid(user, desvioMeu)).toBe(true);
      // De outro usuario
      expect(canEditDesvioRid(user, desvioOutro)).toBe(false);
      expect(canDeleteDesvioRid(user, desvioOutro)).toBe(false);
    });

    it('usuario comum pode editar registro legado com base na matricula', () => {
      const user = mockUser({ id: 'usr-1', matricula: '12345' });
      expect(canEditDesvioRid(user, desvioLegadoMeu)).toBe(true);
    });

    it('override ssma_rid_editar_todas = true permite edicao e exclusao de todos', () => {
      const userComOverride = mockUser({
        id: 'usr-1',
        page_access: { ssma_rid_editar_todas: true },
      });
      expect(canEditDesvioRid(userComOverride, desvioOutro)).toBe(true);
      expect(canDeleteDesvioRid(userComOverride, desvioOutro)).toBe(true);
    });

    it('override ssma_rid_editar_todas = false restringe apenas ao proprio', () => {
      const gestorRestrito = mockUser({
        id: 'usr-1',
        roles: ['gestor'],
        page_access: { ssma_rid_editar_todas: false },
      });
      expect(canEditDesvioRid(gestorRestrito, desvioOutro)).toBe(false);
      expect(canEditDesvioRid(gestorRestrito, desvioMeu)).toBe(true);
    });
  });

  describe('Módulo RH — admin e setor de RH', () => {
    // `sector_id` '1' é o setor RH em core_setores.
    const doRh = (extra: Partial<Profile> = {}) =>
      mockUser({ roles: ['requisitante'], sector_id: '1', ...extra });

    it('libera o módulo para quem é do setor de RH', () => {
      const user = doRh();
      expect(canAccessPage(user, 'rh')).toBe(true);
      expect(canAccessPage(user, 'rh_colaboradores')).toBe(true);
      expect(canAccessPage(user, 'rh_percentual_he')).toBe(true);
    });

    it('libera o módulo para administradores de qualquer setor', () => {
      const admin = mockUser({ roles: ['admin'], sector_id: '5' });
      expect(canAccessPage(admin, 'rh')).toBe(true);
      expect(canAccessPage(admin, 'rh_turnos_cad')).toBe(true);
    });

    it('bloqueia quem não é do RH nem admin', () => {
      const forasteiro = mockUser({ roles: ['comprador'], sector_id: '5' });
      expect(canAccessPage(forasteiro, 'rh')).toBe(false);
      expect(canAccessPage(forasteiro, 'rh_colaboradores')).toBe(false);
    });

    it('respeita bloqueio página a página feito pelo admin', () => {
      const user = doRh({ page_access: { rh_percentual_he: false } });
      expect(canAccessPage(user, 'rh')).toBe(true);
      expect(canAccessPage(user, 'rh_percentual_he')).toBe(false);
    });

    it('libera o módulo por liberação do admin para quem não é do RH', () => {
      // Mesmo critério do banco (public.pode_gerir_rh): a flag `rh` abre o
      // módulo; a flag de uma página abre só ela; o bloqueio da página vence.
      const diretor = mockUser({ roles: ['gestor'], sector_id: '16', page_access: { rh: true, rh_percentual_he: false } });
      expect(canAccessPage(diretor, 'rh')).toBe(true);
      expect(canAccessPage(diretor, 'rh_colaboradores')).toBe(true);
      expect(canAccessPage(diretor, 'rh_percentual_he')).toBe(false);
      const soUma = mockUser({ roles: ['comprador'], sector_id: '5', page_access: { rh_turnos_cad: true } });
      expect(canAccessPage(soUma, 'rh_turnos_cad')).toBe(true);
      expect(canAccessPage(soUma, 'rh_colaboradores')).toBe(false);
    });
  });

  describe('Módulo Financeiro — setores Financeiro, Contabilidade e Controladoria', () => {
    // sector_id 6 = Financeiro, 7 = Contabilidade, 18 = Controladoria em core_setores.
    it.each(['6', '7', '18'])('libera todo o módulo para o setor %s', (setorId) => {
      const user = mockUser({ roles: ['requisitante'], sector_id: setorId });
      expect(canAccessPage(user, 'financeiro_home')).toBe(true);
      expect(canAccessPage(user, 'fin_contas_pagar')).toBe(true);
      expect(canAccessPage(user, 'fin_faturamento_gwjaco')).toBe(true);
    });

    it('mantém o acesso de quem já tinha por papel, fora desses setores', () => {
      // comprador/coordenador_suprimentos continuam liberados pelo defaultRoles
      // já existente — a regra por setor é aditiva, não substitui.
      const comprador = mockUser({ roles: ['comprador'], sector_id: '5' });
      expect(canAccessPage(comprador, 'financeiro_home')).toBe(true);
      // fin_contas_pagar é só admin no defaultRoles; comprador de outro setor não entra.
      expect(canAccessPage(comprador, 'fin_contas_pagar')).toBe(false);
    });

    it('bloqueia quem não é dos setores nem tem o papel exigido pela página', () => {
      const forasteiro = mockUser({ roles: ['requisitante'], sector_id: '5' });
      expect(canAccessPage(forasteiro, 'financeiro_home')).toBe(false);
      expect(canAccessPage(forasteiro, 'fin_faturamento_gwjaco')).toBe(false);
    });

    it('respeita bloqueio página a página feito pelo admin, mesmo sendo do setor', () => {
      const user = mockUser({ roles: ['requisitante'], sector_id: '6', page_access: { fin_faturamento_gwjaco: false } });
      expect(canAccessPage(user, 'financeiro_home')).toBe(true);
      expect(canAccessPage(user, 'fin_faturamento_gwjaco')).toBe(false);
    });
  });

  describe('GROUP_ORDER — ordem dos módulos no menu', () => {
    it('Controle de Entrega fica no Planejamento com o mesmo id de acesso', () => {
      expect(PAGES.find(page => page.id === 'prod_entrega')).toMatchObject({
        path: '/planejamento/controle-entrega',
        group: 'PLANEJAMENTO',
      });
    });

    it('registra as duas telas de acompanhamento do Planejamento', () => {
      expect(PAGES.find(page => page.id === 'planejamento_acompanhamento_geral')).toMatchObject({
        path: '/planejamento/acompanhamento-geral',
        group: 'PLANEJAMENTO',
      });
      expect(PAGES.find(page => page.id === 'planejamento_acompanhamento_diario_tv')).toMatchObject({
        path: '/planejamento/acompanhamento-diario-tv',
        group: 'PLANEJAMENTO',
      });
    });

    it('cobre todos os grupos de PAGES', () => {
      // Grupo fora desta lista simplesmente não é renderizado no Sidebar, sem
      // erro nenhum — foi assim que o módulo de RH nasceu invisível no menu.
      const gruposDasPaginas = Array.from(new Set(PAGES.map(p => p.group)));
      const faltando = gruposDasPaginas.filter(g => !GROUP_ORDER.includes(g as any));
      expect(faltando).toEqual([]);
    });

    it('não lista grupo que não existe em PAGES', () => {
      const gruposDasPaginas = new Set(PAGES.map(p => p.group));
      const sobrando = GROUP_ORDER.filter(g => !gruposDasPaginas.has(g));
      expect(sobrando).toEqual([]);
    });

    it('inclui o hub SSMA como módulo lateral', () => {
      const ssma = PAGES.find(page => page.id === 'ssma');

      expect(ssma).toMatchObject({ group: 'SSMA', path: '/ssma' });
      expect(GROUP_ORDER).toContain('SSMA');
    });
  });

  describe('FORMULARIO_SUBPERMISSOES & getPageGroups', () => {
    it('deve definir os 5 grupos essenciais de formulários incluindo SSMA', () => {
      const grupos = FORMULARIO_SUBPERMISSOES.map(s => s.grupoId);
      expect(grupos).toContain('portaria');
      expect(grupos).toContain('logistica');
      expect(grupos).toContain('rh');
      expect(grupos).toContain('almoxarifado');
      expect(grupos).toContain('ssma');
    });

    it('getPageGroups deve agrupar as páginas e feature flags', () => {
      const groups = getPageGroups();
      expect(groups.length).toBeGreaterThan(0);
      const geral = groups.find(g => g.group === 'GERAL');
      expect(geral).toBeDefined();
      expect(geral?.pages.some(p => p.id === 'formularios')).toBe(true);

      // O grupo RH agora é o módulo de RH (hub + cadastros das tabelas), não a
      // página solta do formulário legado — esta continua fora de qualquer
      // grupo próprio, sob "Formulários".
      const rh = groups.find(g => g.group === 'RH');
      expect(rh).toBeDefined();
      expect(rh?.pages.some(p => p.id === 'rh')).toBe(true);
      expect(rh?.pages.some(p => p.id === 'rh_colaboradores')).toBe(true);
      expect(rh?.pages.some(p => p.id === 'rh_ase_hora_extra')).toBe(false);

      // Deve incluir os formulários detalhados no grupo SUBPERMISSÕES DE FORMULÁRIOS
      const subForm = groups.find(g => g.group === 'SUBPERMISSÕES DE FORMULÁRIOS');
      expect(subForm).toBeDefined();
      expect(subForm?.pages.some(p => p.id === 'form_ssma_rid')).toBe(true);
      expect(subForm?.pages.some(p => p.id === 'form_almoxarifado_recebimento')).toBe(true);
      expect(subForm?.pages.some(p => p.id === 'form_portaria_plantao')).toBe(true);
    });
  });

  describe('canAccessForm & Regras para Visualizadores', () => {
    it('isUserVisualizador deve identificar corretamente o perfil', () => {
      expect(isUserVisualizador(mockUser({ roles: ['visualizador'] }))).toBe(true);
      expect(isUserVisualizador(mockUser({ roles: ['visualizador', 'admin'] }))).toBe(false);
      expect(isUserVisualizador(mockUser({ roles: ['requisitante'] }))).toBe(false);
      expect(isUserVisualizador(mockUser({ roles: ['gestor'] }))).toBe(false);
    });

    it('para visualizador comum, Qualidade e SSMA nascem desmarcados/bloqueados por padrão', () => {
      const visGeral = mockUser({
        roles: ['visualizador'],
        setor_id: '9', // TI
      });

      // SSMA e RID não são mais liberados por padrão para usuários comuns
      expect(canAccessForm(visGeral, 'form_ssma_rid')).toBe(false);
      expect(canAccessForm(visGeral, 'form_ssma_alcoolemia')).toBe(false);
      expect(canAccessFormGroup(visGeral, 'ssma')).toBe(false);
      expect(canAccessPage(visGeral, 'ssma')).toBe(false);

      // Qualidade também nasce bloqueada por padrão
      expect(canAccessPage(visGeral, 'qualidade_home')).toBe(false);
      expect(canAccessPage(visGeral, 'qualidade_rnc')).toBe(false);

      // Outros formulários de outros setores permanecem bloqueados
      expect(canAccessForm(visGeral, 'form_almoxarifado_recebimento')).toBe(false);
      expect(canAccessForm(visGeral, 'form_portaria_plantao')).toBe(false);
      expect(canAccessForm(visGeral, 'form_logistica_expedicao')).toBe(false);
      expect(canAccessForm(visGeral, 'form_rh_ase')).toBe(false);
    });

    it('visualizador do Almoxarifado pode ver os formulários do Almoxarifado, enquanto SSMA permanece bloqueado', () => {
      const visAlmox = mockUser({
        roles: ['visualizador'],
        setor_id: '2', // Setor Almoxarifado
      });

      // SSMA nasce bloqueado
      expect(canAccessForm(visAlmox, 'form_ssma_rid')).toBe(false);
      expect(canAccessFormGroup(visAlmox, 'ssma')).toBe(false);

      // Formulários do seu próprio setor (Almoxarifado) liberados por padrão
      expect(canAccessForm(visAlmox, 'form_almoxarifado_recebimento')).toBe(true);
      expect(canAccessFormGroup(visAlmox, 'almoxarifado')).toBe(true);

      // Formulários de outros setores permanecem bloqueados
      expect(canAccessForm(visAlmox, 'form_portaria_plantao')).toBe(false);
      expect(canAccessForm(visAlmox, 'form_portaria_carretas')).toBe(false);
      expect(canAccessForm(visAlmox, 'form_logistica_expedicao')).toBe(false);
      expect(canAccessForm(visAlmox, 'form_rh_ase')).toBe(false);
    });

    it('visualizador da Portaria pode ver os formulários da Portaria por setor', () => {
      const visPortaria = mockUser({
        roles: ['visualizador'],
        setor_id: '19', // Setor Portaria
      });

      // SSMA bloqueado
      expect(canAccessForm(visPortaria, 'form_ssma_rid')).toBe(false);

      // Formulários de Portaria liberados
      expect(canAccessForm(visPortaria, 'form_portaria_plantao')).toBe(true);
      expect(canAccessForm(visPortaria, 'form_portaria_transportes')).toBe(true);
      expect(canAccessForm(visPortaria, 'form_portaria_carretas')).toBe(true);
      expect(canAccessFormGroup(visPortaria, 'portaria')).toBe(true);

      // Almoxarifado bloqueado
      expect(canAccessForm(visPortaria, 'form_almoxarifado_recebimento')).toBe(false);
      expect(canAccessFormGroup(visPortaria, 'almoxarifado')).toBe(false);
    });

    it('administrador pode liberar pontualmente qualquer formulário ou módulo (inclusive SSMA e Qualidade)', () => {
      const visComOverrides = mockUser({
        roles: ['visualizador'],
        setor_id: '2', // Almoxarifado
        page_access: {
          form_portaria_carretas: true,
          form_ssma_rid: true,
          qualidade_home: true,
        },
      });

      expect(canAccessForm(visComOverrides, 'form_almoxarifado_recebimento')).toBe(true);
      expect(canAccessForm(visComOverrides, 'form_portaria_carretas')).toBe(true);
      expect(canAccessFormGroup(visComOverrides, 'portaria')).toBe(true);

      // SSMA/RID liberado via override pontual
      expect(canAccessForm(visComOverrides, 'form_ssma_rid')).toBe(true);
      expect(canAccessFormGroup(visComOverrides, 'ssma')).toBe(true);

      // Qualidade liberada via override pontual
      expect(canAccessPage(visComOverrides, 'qualidade_home')).toBe(true);
    });

    it('administrador pode bloquear pontualmente um formulário do próprio setor do visualizador', () => {
      const visAlmoxBloqueado = mockUser({
        roles: ['visualizador'],
        setor_id: '2',
        page_access: {
          form_almoxarifado_recebimento: false, // Bloqueio manual pontual pelo admin
        },
      });

      expect(canAccessForm(visAlmoxBloqueado, 'form_almoxarifado_recebimento')).toBe(false);
      expect(canAccessForm(visAlmoxBloqueado, 'form_ssma_rid')).toBe(false);
    });

    it('administrador ativo de outro setor acessa todos os formulários, inclusive o ISP', () => {
      const admin = mockUser({ roles: ['admin'], status: 'ativo' });
      for (const form of FORMULARIOS_DETALHADOS) {
        expect(canAccessForm(admin, form.id)).toBe(true);
      }
      expect(canAccessFormGroup(admin, 'portaria')).toBe(true);
      expect(canAccessFormGroup(admin, 'logistica')).toBe(true);
      expect(canAccessFormGroup(admin, 'rh')).toBe(true);
      expect(canAccessFormGroup(admin, 'almoxarifado')).toBe(true);
      expect(canAccessFormGroup(admin, 'ssma')).toBe(true);
    });
  });

  describe('Módulo SSMA estratificado e cancelamento de Ficha de EPI', () => {
    it('expõe opções estratificadas de SSMA no grupo SSMA em getPageGroups', () => {
      const ssma = getPageGroups().find(g => g.group === 'SSMA');
      expect(ssma).toBeDefined();
      const ids = ssma!.pages.map(p => p.id);
      expect(ids).toEqual(expect.arrayContaining([
        'ssma',
        'ssma_book_epis',
        'ssma_epi_por_funcao',
        'ssma_ficha_epi_cancelar',
        'ssma_rid_editar_todas',
        'ssma_rid_relatorio',
        'ssma_biometria',
        'bio_assinar',
        'bio_cadastrar',
      ]));
    });

    it('cancelar Ficha de EPI / retirar item nasce bloqueado e libera só para admin ou flag explícita', () => {
      expect(canCancelarFichaEpi(mockUser({ roles: ['admin'] }))).toBe(true);
      expect(canCancelarFichaEpi(mockUser({ roles: ['gestor'], sector_id: '13' }))).toBe(false);
      expect(canCancelarFichaEpi(mockUser({ roles: ['requisitante'], page_access: { form_ssma: true, form_ssma_ficha_epi: true } }))).toBe(false);
      expect(canCancelarFichaEpi(mockUser({ roles: ['requisitante'], page_access: { ssma_ficha_epi_cancelar: true } }))).toBe(true);
      expect(canAccessPage(mockUser({ roles: ['requisitante'] }), 'ssma_ficha_epi_cancelar')).toBe(false);
      expect(canAccessPage(mockUser({ roles: ['requisitante'], page_access: { ssma_ficha_epi_cancelar: true } }), 'ssma_ficha_epi_cancelar')).toBe(true);
    });

    it('Book de EPIs e EPI por função herdam SSMA e aceitam override individual', () => {
      const semSsma = mockUser({ roles: ['requisitante'] });
      expect(canAccessPage(semSsma, 'ssma_book_epis')).toBe(false);
      expect(canAccessPage(semSsma, 'ssma_epi_por_funcao')).toBe(false);

      const comSsma = mockUser({ roles: ['requisitante'], page_access: { form_ssma: true } });
      expect(canAccessPage(comSsma, 'ssma_book_epis')).toBe(true);
      expect(canAccessPage(comSsma, 'ssma_epi_por_funcao')).toBe(true);

      const bloqueioPontual = mockUser({ roles: ['requisitante'], page_access: { form_ssma: true, ssma_book_epis: false } });
      expect(canAccessPage(bloqueioPontual, 'ssma_book_epis')).toBe(false);
      expect(canAccessPage(bloqueioPontual, 'ssma_epi_por_funcao')).toBe(true);

      const liberacaoPontual = mockUser({ roles: ['requisitante'], page_access: { ssma_book_epis: true } });
      expect(canAccessPage(liberacaoPontual, 'ssma_book_epis')).toBe(true);
      expect(canAccessPage(liberacaoPontual, 'ssma_epi_por_funcao')).toBe(false);
    });
  });

  describe('Planejamento — Aqui TEN Melhoria! (Kaizen)', () => {
    it('nasce fechado no código e abre pelo page_access, como o RID', () => {
      const semLiberacao = mockUser({ roles: ['requisitante'] });
      expect(canAccessForm(semLiberacao, 'form_planejamento_kaizen')).toBe(false);
      expect(canAccessFormGroup(semLiberacao, 'planejamento')).toBe(false);

      const liberado = mockUser({ roles: ['visualizador'], page_access: { form_planejamento_kaizen: true } });
      expect(canAccessForm(liberado, 'form_planejamento_kaizen')).toBe(true);
      expect(canAccessFormGroup(liberado, 'planejamento')).toBe(true);
    });

    it('validar a implantação é do admin ou de quem recebeu a flag', () => {
      expect(canValidarKaizen(mockUser({ roles: ['admin'] }))).toBe(true);
      expect(canValidarKaizen(mockUser({ roles: ['gestor'] }))).toBe(false);
      expect(canValidarKaizen(mockUser({ roles: ['gestor'], page_access: { plan_kaizen_validar: true } }))).toBe(true);
    });
  });
});

describe('Treinamentos', () => {
  it('nasce restrito ao admin e é liberado por page_access (regra 4)', () => {
    expect(canAccessPage(mockUser({ roles: ['admin'] }), 'treinamentos')).toBe(true);
    expect(canAccessPage(mockUser({ roles: ['requisitante'] }), 'treinamentos')).toBe(false);
    expect(canAccessPage(mockUser({ roles: ['requisitante'], page_access: { treinamentos: true } }), 'treinamentos')).toBe(true);
    expect(PAGES.find(p => p.id === 'treinamentos')?.group).toBe('GERAL');
  });

  it('gerenciar trilhas: admin ou flag trein_gerenciar', () => {
    expect(canGerenciarTreinamentos(mockUser({ roles: ['admin'] }))).toBe(true);
    expect(canGerenciarTreinamentos(mockUser({ roles: ['gestor'] }))).toBe(false);
    expect(canGerenciarTreinamentos(mockUser({ roles: ['gestor'], page_access: { trein_gerenciar: true } }))).toBe(true);
  });
});

describe('Pendências', () => {
  it('Processamento de NF: só o setor Suprimentos, salvo liberação individual do admin', () => {
    expect(canAccessPage(mockUser({ roles: ['comprador'], sector_id: '5' }), 'sup_pendencias_processamento')).toBe(true);
    expect(canAccessPage(mockUser({ roles: ['visualizador'], sector_id: '5' }), 'sup_pendencias_processamento')).toBe(true);
    // Comprador de outro setor não vê mais pelo papel.
    expect(canAccessPage(mockUser({ roles: ['comprador'], sector_id: '2' }), 'sup_pendencias_processamento')).toBe(false);
    expect(canAccessPage(mockUser({ roles: ['gestor'], sector_id: '7', page_access: { sup_pendencias_processamento: true } }), 'sup_pendencias_processamento')).toBe(true);
    expect(canAccessPage(mockUser({ roles: ['comprador'], sector_id: '5', page_access: { sup_pendencias_processamento: false } }), 'sup_pendencias_processamento')).toBe(false);
  });

  it('a página abre para Suprimentos, Almoxarifado e aprovadores; fica fora do menu de Suprimentos', () => {
    expect(canAccessPage(mockUser({ sector_id: '5' }), 'geral_pendencias')).toBe(true);
    expect(canAccessPage(mockUser({ sector_id: '2' }), 'geral_pendencias')).toBe(true);
    expect(canAccessPage(mockUser({ sector_id: '9', aprovador_setores: ['9'] }), 'geral_pendencias')).toBe(true);
    expect(canAccessPage(mockUser({ sector_id: '9' }), 'geral_pendencias')).toBe(false);
    expect(PAGES.find(p => p.id === 'sup_pendencias_processamento')).toMatchObject({ group: 'GERAL', menuPai: '/pendencias' });
  });
});

describe('tituloAba', () => {
  it('usa o rótulo da página e o nome do app', () => {
    const formularios = PAGES.find(p => p.path === '/formularios');
    expect(formularios).toBeDefined();
    expect(tituloAba('/formularios')).toBe(`${formularios!.label} · SISTEN`);
  });

  it('usa o rótulo do formulário nas rotas /formularios/...', () => {
    expect(tituloAba('/formularios/portaria-relatorio')).toBe('Relatório de Ocorrências · SISTEN');
  });

  it('volta ao título completo no Início e em rota desconhecida', () => {
    expect(tituloAba('/')).toBe(TITULO_APP);
    expect(tituloAba('/nao-existe')).toBe(TITULO_APP);
  });
});
