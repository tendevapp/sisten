-- =====================================================================
-- SSMA — Ficha de EPI: permissao dedicada de cancelamento, retirada de
-- item unico e log imutavel de auditoria.
--
-- Regras:
--   1. Cancelar ficha ou retirar um item exige perfil admin ou a flag
--      `ssma_ficha_epi_cancelar` em `core_perfis.page_access` (nasce
--      desmarcada; mesmo quem lancou a ficha nao cancela sem a flag).
--   2. Toda operacao de cancelamento ou retirada de item grava registro
--      em `public.ssma_fichas_epi_log` (imutavel via API).
--   3. Retirar um item funciona em qualquer ficha ativa (assinada ou
--      pendente). Se for o ultimo item da ficha, a ficha inteira e
--      cancelada automaticamente. Requisicoes (RQB) e Retiradas sem
--      Saldo (RSS) vinculadas e ainda nao exportadas sao ajustadas ou
--      excluidas; as ja exportadas geram evento de contingencia para
--      estorno no SAP.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabela de log imutavel
-- ---------------------------------------------------------------------
create table if not exists public.ssma_fichas_epi_log (
  id bigint generated always as identity primary key,
  ficha_id uuid not null references public.ssma_fichas_epi(id) on delete cascade,
  ficha_codigo text not null,
  colaborador_nome text,
  colaborador_registro text,
  operacao text not null check (operacao in ('cancelar_ficha', 'remover_item')),
  motivo text not null,
  item_id uuid,
  item_resumo text,
  antes jsonb,
  depois jsonb,
  por_id text not null,
  por_nome text,
  created_at timestamptz not null default now()
);

create index if not exists ssma_fichas_epi_log_ficha_idx
  on public.ssma_fichas_epi_log (ficha_id, created_at desc);
create index if not exists ssma_fichas_epi_log_created_idx
  on public.ssma_fichas_epi_log (created_at desc);

alter table public.ssma_fichas_epi_log enable row level security;
revoke all on table public.ssma_fichas_epi_log from public, anon, authenticated;
grant select on table public.ssma_fichas_epi_log to authenticated;

drop policy if exists ssma_fichas_epi_log_select on public.ssma_fichas_epi_log;
create policy ssma_fichas_epi_log_select on public.ssma_fichas_epi_log
  for select to authenticated
  using (
    (select public.ssma_book_epis_pode_acessar())
    or public.has_role('admin')
    or public.has_page_access('ssma_ficha_epi_cancelar')
  );

-- ---------------------------------------------------------------------
-- 2. Helper de permissao: admin ou flag ssma_ficha_epi_cancelar
-- ---------------------------------------------------------------------
create or replace function public.ssma_ficha_epi_pode_cancelar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_role('admin')
      or public.has_page_access('ssma_ficha_epi_cancelar');
$$;

revoke all on function public.ssma_ficha_epi_pode_cancelar() from public, anon;
grant execute on function public.ssma_ficha_epi_pode_cancelar() to authenticated;

-- ---------------------------------------------------------------------
-- 3. Cancelamento da ficha inteira: permissao dedicada + gravacao de log
-- ---------------------------------------------------------------------
create or replace function public.ssma_ficha_epi_cancelar(p_ficha_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ficha public.ssma_fichas_epi;
  v_uid text := (auth.uid())::text;
  v_nome text;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_itens jsonb;
  v_antes jsonb;
begin
  if v_motivo is null then
    raise exception 'Informe o motivo do cancelamento.' using errcode = '22023';
  end if;

  if not public.ssma_ficha_epi_pode_cancelar() then
    raise exception 'Sem permissão para cancelar ficha de EPI. Solicite a liberação em Módulos de Acesso (SSMA).' using errcode = '42501';
  end if;

  select * into v_ficha
    from public.ssma_fichas_epi where id = p_ficha_id for update;

  if not found then
    raise exception 'Ficha não encontrada.' using errcode = 'P0002';
  end if;
  if v_ficha.status = 'CANCELADA' then
    return;
  end if;

  select name into v_nome from public.core_perfis where id = v_uid;

  select coalesce(jsonb_agg(to_jsonb(i) order by i.ordem), '[]'::jsonb)
    into v_itens
    from public.ssma_fichas_epi_itens i
   where i.ficha_id = v_ficha.id;

  v_antes := (to_jsonb(v_ficha) - 'assinatura_colaborador') || jsonb_build_object(
    'assinatura_colaborador', case when v_ficha.assinatura_colaborador is not null then 'assinada' else null end,
    'itens', v_itens
  );

  update public.ssma_fichas_epi
     set status = 'CANCELADA',
         cancelamento_motivo = v_motivo,
         cancelado_por = v_uid,
         cancelado_por_nome = v_nome,
         cancelado_em = now()
   where id = p_ficha_id;

  insert into public.ssma_fichas_epi_log (
    ficha_id, ficha_codigo, colaborador_nome, colaborador_registro,
    operacao, motivo, antes, depois, por_id, por_nome
  ) values (
    v_ficha.id,
    v_ficha.codigo,
    v_ficha.nome,
    v_ficha.registro,
    'cancelar_ficha',
    v_motivo,
    v_antes,
    jsonb_build_object(
      'status', 'CANCELADA',
      'cancelamento_motivo', v_motivo,
      'qtd_itens', jsonb_array_length(v_itens)
    ),
    v_uid,
    v_nome
  );
end;
$$;

revoke all on function public.ssma_ficha_epi_cancelar(uuid, text) from public, anon;
grant execute on function public.ssma_ficha_epi_cancelar(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Retirar apenas um item de uma ficha ativa (assinada ou pendente)
-- ---------------------------------------------------------------------
create or replace function public.ssma_ficha_epi_remover_item(p_item_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.ssma_fichas_epi_itens;
  v_ficha public.ssma_fichas_epi;
  v_uid text := (auth.uid())::text;
  v_nome text;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_total_itens int;
  v_mat text;
  v_restante numeric;
  v_r record;
  v_ri record;
  v_s record;
  v_rqb_mod boolean;
  v_rqb_restantes int;
  v_novos_itens jsonb;
  v_el jsonb;
  v_el_mat text;
  v_el_qtd numeric;
  v_s_mod boolean;
  v_atualizadas text[] := '{}';
  v_excluidas text[] := '{}';
  v_estorno text[] := '{}';
  v_resumo_item text;
  v_texto_motivo_rqb text;
begin
  if v_motivo is null then
    raise exception 'Informe o motivo para retirar o item da ficha.' using errcode = '22023';
  end if;

  if not public.ssma_ficha_epi_pode_cancelar() then
    raise exception 'Sem permissão para retirar item da ficha de EPI. Solicite a liberação em Módulos de Acesso (SSMA).' using errcode = '42501';
  end if;

  select * into v_item
    from public.ssma_fichas_epi_itens
   where id = p_item_id
   for update;

  if not found then
    raise exception 'Item da ficha não encontrado.' using errcode = 'P0002';
  end if;

  select * into v_ficha
    from public.ssma_fichas_epi
   where id = v_item.ficha_id
   for update;

  if not found then
    raise exception 'Ficha não encontrada.' using errcode = 'P0002';
  end if;

  if v_ficha.status <> 'ATIVA' then
    raise exception 'Só é possível retirar itens de uma ficha ativa.' using errcode = '22023';
  end if;

  select count(*)::int into v_total_itens
    from public.ssma_fichas_epi_itens
   where ficha_id = v_ficha.id;

  -- Se for o unico item da ficha, cancela a ficha inteira automaticamente.
  if v_total_itens <= 1 then
    perform public.ssma_ficha_epi_cancelar(
      v_ficha.id,
      v_motivo || ' (único item retirado: ' || v_item.descricao || ')'
    );
    return jsonb_build_object(
      'ficha_cancelada', true,
      'ficha_codigo', v_ficha.codigo,
      'item_descricao', v_item.descricao,
      'atualizadas', '[]'::jsonb,
      'excluidas', '[]'::jsonb,
      'estorno', '[]'::jsonb
    );
  end if;

  select name into v_nome from public.core_perfis where id = v_uid;

  v_resumo_item := v_item.descricao
    || ' (qtd ' || trim_scale(v_item.quantidade)::text
    || case when nullif(trim(coalesce(v_item.codigo_sap, '')), '') is not null
            then ' · SAP ' || trim(v_item.codigo_sap) else '' end
    || case when nullif(trim(coalesce(v_item.ca, '')), '') is not null
            then ' · CA ' || trim(v_item.ca) else '' end
    || ')';

  delete from public.ssma_fichas_epi_itens where id = v_item.id;

  -- Sincroniza RQB e RSS vinculadas quando o item tem codigo SAP.
  v_mat := ltrim(upper(trim(coalesce(v_item.codigo_sap, ''))), '0');
  v_restante := v_item.quantidade;
  v_texto_motivo_rqb := 'Item ' || v_item.descricao || ' retirado da ficha ' || v_ficha.codigo || ': ' || v_motivo;

  if v_mat <> '' then
    -- A) Requisicoes no Balcao (RQB) vinculadas diretamente a ficha e ainda nao exportadas
    perform set_config('sisten.rqb_ficha_sync', '1', true);
    for v_r in
      select * from public.alm_req_balcao
       where origem = 'ficha_epi' and not excluido
         and (origem_id = v_ficha.id or (origem_id is null and origem_ref = v_ficha.codigo))
       order by created_at
    loop
      exit when v_restante <= 0;
      if v_r.exportacao_id is not null then
        if exists (
          select 1 from public.alm_req_balcao_itens ri
           where ri.requisicao_id = v_r.id
             and ltrim(upper(trim(ri.material)), '0') = v_mat
        ) then
          v_estorno := v_estorno || v_r.codigo;
        end if;
        continue;
      end if;

      v_rqb_mod := false;
      for v_ri in
        select * from public.alm_req_balcao_itens
         where requisicao_id = v_r.id
           and ltrim(upper(trim(material)), '0') = v_mat
         order by ordem, id
      loop
        exit when v_restante <= 0;
        if v_ri.quantidade <= v_restante then
          delete from public.alm_req_balcao_itens where id = v_ri.id;
          v_restante := v_restante - v_ri.quantidade;
          v_rqb_mod := true;
        else
          update public.alm_req_balcao_itens
             set quantidade = quantidade - v_restante
           where id = v_ri.id;
          v_restante := 0;
          v_rqb_mod := true;
        end if;
      end loop;

      if v_rqb_mod then
        select count(*)::int into v_rqb_restantes
          from public.alm_req_balcao_itens
         where requisicao_id = v_r.id;

        if v_rqb_restantes = 0 then
          update public.alm_req_balcao
             set excluido = true, excluido_em = now(), excluido_por = coalesce(v_nome, 'SSMA')
           where id = v_r.id;
          perform public.alm_req_balcao_log(
            v_r.id,
            'exclusao',
            jsonb_build_array(jsonb_build_object('campo', 'motivo', 'de', null, 'para', v_texto_motivo_rqb)),
            'Excluída após retirada do único item na ficha ' || v_ficha.codigo || '.',
            coalesce(v_nome, 'SSMA')
          );
          v_excluidas := v_excluidas || v_r.codigo;
        else
          perform public.alm_req_balcao_log(
            v_r.id,
            'edicao',
            jsonb_build_array(jsonb_build_object('campo', 'itens', 'de', v_resumo_item, 'para', 'removido')),
            v_texto_motivo_rqb,
            coalesce(v_nome, 'SSMA')
          );
          v_atualizadas := v_atualizadas || v_r.codigo;
        end if;
      end if;
    end loop;
    perform set_config('sisten.rqb_ficha_sync', '', true);

    -- B) Retiradas sem Saldo (RSS) pendentes vinculadas a ficha
    if v_restante > 0 then
      perform set_config('sisten.alm_sol_extra_rpc', '1', true);
      for v_s in
        select * from public.alm_solicitacao_extra
         where origem = 'ficha_epi' and excluido_em is null and status = 'PENDENTE'
           and (origem_id = v_ficha.id or (origem_id is null and origem_ref = v_ficha.codigo))
         order by created_at
      loop
        exit when v_restante <= 0;
        if exists (
          select 1 from public.alm_req_balcao r
           where r.origem = 'sol_extra_sem_saldo' and r.origem_ref = v_s.codigo
             and not r.excluido and r.exportacao_id is not null
        ) then
          if exists (
            select 1 from jsonb_array_elements(coalesce(v_s.itens, '[]'::jsonb)) x
             where ltrim(upper(trim(coalesce(x->>'material', ''))), '0') = v_mat
          ) then
            v_estorno := v_estorno || v_s.codigo;
          end if;
          continue;
        end if;

        v_novos_itens := '[]'::jsonb;
        v_s_mod := false;
        for v_el in select * from jsonb_array_elements(coalesce(v_s.itens, '[]'::jsonb))
        loop
          v_el_mat := ltrim(upper(trim(coalesce(v_el->>'material', ''))), '0');
          v_el_qtd := coalesce(nullif(v_el->>'quantidade', '')::numeric, 0);
          if v_el_mat = v_mat and v_restante > 0 then
            if v_el_qtd <= v_restante then
              v_restante := v_restante - v_el_qtd;
              v_s_mod := true;
            else
              v_novos_itens := v_novos_itens || jsonb_build_array(
                jsonb_set(v_el, '{quantidade}', to_jsonb(v_el_qtd - v_restante))
              );
              v_restante := 0;
              v_s_mod := true;
            end if;
          else
            v_novos_itens := v_novos_itens || jsonb_build_array(v_el);
          end if;
        end loop;

        if v_s_mod then
          if jsonb_array_length(v_novos_itens) = 0 then
            update public.alm_solicitacao_extra
               set excluido_em = now(), excluido_por = coalesce(v_nome, 'SSMA')
             where id = v_s.id;
            update public.alm_req_balcao
               set excluido = true, excluido_em = now(), excluido_por = coalesce(v_nome, 'SSMA')
             where origem = 'sol_extra_sem_saldo' and origem_ref = v_s.codigo
               and not excluido and exportacao_id is null;
            v_excluidas := v_excluidas || v_s.codigo;
          else
            update public.alm_solicitacao_extra
               set itens = v_novos_itens
             where id = v_s.id;
            -- Ajusta tambem eventual RQB nao exportada ligada a essa RSS.
            delete from public.alm_req_balcao_itens ri
             using public.alm_req_balcao r
             where ri.requisicao_id = r.id
               and r.origem = 'sol_extra_sem_saldo'
               and r.origem_ref = v_s.codigo
               and not r.excluido
               and r.exportacao_id is null
               and ltrim(upper(trim(ri.material)), '0') = v_mat
               and not exists (
                 select 1 from jsonb_array_elements(v_novos_itens) x
                  where ltrim(upper(trim(coalesce(x->>'material', ''))), '0') = v_mat
               );
            v_atualizadas := v_atualizadas || v_s.codigo;
          end if;
        end if;
      end loop;
      perform set_config('sisten.alm_sol_extra_rpc', '', true);
    end if;

    if cardinality(v_atualizadas) + cardinality(v_excluidas) + cardinality(v_estorno) > 0 then
      insert into public.alm_contingencias_eventos (acao, verificacao, referencia, resumo, detalhe, por_id, por_nome)
      values (
        'correcao',
        'ficha_item_removido',
        v_ficha.codigo,
        'Item retirado da ficha ' || v_ficha.codigo || ' (' || v_resumo_item || ')'
          || case when cardinality(v_atualizadas) > 0 then '; atualizada(s): ' || array_to_string(v_atualizadas, ', ') else '' end
          || case when cardinality(v_excluidas) > 0 then '; excluída(s): ' || array_to_string(v_excluidas, ', ') else '' end
          || case when cardinality(v_estorno) > 0 then '; já exportada(s), pedir estorno: ' || array_to_string(v_estorno, ', ') else '' end,
        jsonb_build_object(
          'item', v_resumo_item,
          'motivo', v_motivo,
          'atualizadas', to_jsonb(v_atualizadas),
          'excluidas', to_jsonb(v_excluidas),
          'estorno', to_jsonb(v_estorno)
        ),
        v_uid,
        v_nome
      );
    end if;
  end if;

  insert into public.ssma_fichas_epi_log (
    ficha_id, ficha_codigo, colaborador_nome, colaborador_registro,
    operacao, motivo, item_id, item_resumo, antes, depois, por_id, por_nome
  ) values (
    v_ficha.id,
    v_ficha.codigo,
    v_ficha.nome,
    v_ficha.registro,
    'remover_item',
    v_motivo,
    v_item.id,
    v_resumo_item,
    to_jsonb(v_item),
    jsonb_build_object(
      'itens_restantes', v_total_itens - 1,
      'atualizadas', to_jsonb(v_atualizadas),
      'excluidas', to_jsonb(v_excluidas),
      'estorno', to_jsonb(v_estorno)
    ),
    v_uid,
    v_nome
  );

  return jsonb_build_object(
    'ficha_cancelada', false,
    'ficha_codigo', v_ficha.codigo,
    'item_descricao', v_item.descricao,
    'atualizadas', to_jsonb(v_atualizadas),
    'excluidas', to_jsonb(v_excluidas),
    'estorno', to_jsonb(v_estorno)
  );
end;
$$;

revoke all on function public.ssma_ficha_epi_remover_item(uuid, text) from public, anon;
grant execute on function public.ssma_ficha_epi_remover_item(uuid, text) to authenticated;

notify pgrst, 'reload schema';
