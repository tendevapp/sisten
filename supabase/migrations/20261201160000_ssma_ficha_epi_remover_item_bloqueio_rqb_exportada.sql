-- =====================================================================
-- SSMA — Ficha de EPI: retirar item exige sincronizacao com RQB e
-- bloqueia se a RQB vinculada ao item ja foi exportada ao SAP.
--
-- Regras:
--   1. `ssma_ficha_epi_item_situacao_rqb(p_item_id)` consulta se o item
--      consta em alguma RQB (ou RSS) vinculada a ficha, indicando:
--        - bloqueada: true se alguma RQB contendo o item ja foi exportada
--          (`exportacao_id is not null` ou `doc_sap is not null`) ou se a
--          RSS ligada ja foi baixada/finalizada;
--        - rqbs_exportadas: lista de RQBs/RSSs que impedem a retirada;
--        - rqbs_abertas / rss_abertas: baixas ainda nao exportadas das
--          quais o item sera removido automaticamente.
--   2. `ssma_ficha_epi_remover_item(p_item_id, p_motivo)` bloqueia a
--      operacao (inclusive se for o ultimo item da ficha) quando
--      `bloqueada = true`, avisando para regularizar/reabrir a baixa no
--      Almoxarifado antes de retirar o item da ficha de EPI.
-- =====================================================================

create or replace function public.ssma_ficha_epi_item_situacao_rqb(p_item_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.ssma_fichas_epi_itens;
  v_ficha public.ssma_fichas_epi;
  v_mat text;
  v_exportadas jsonb := '[]'::jsonb;
  v_rqbs_abertas text[] := '{}';
  v_rss_abertas text[] := '{}';
  v_r record;
  v_s record;
begin
  if not (public.ssma_book_epis_pode_acessar() or public.ssma_ficha_epi_pode_cancelar()) then
    raise exception 'Sem acesso à Ficha de EPI.' using errcode = '42501';
  end if;

  select * into v_item from public.ssma_fichas_epi_itens where id = p_item_id;
  if not found then
    raise exception 'Item da ficha não encontrado.' using errcode = 'P0002';
  end if;

  select * into v_ficha from public.ssma_fichas_epi where id = v_item.ficha_id;
  if not found then
    raise exception 'Ficha não encontrada.' using errcode = 'P0002';
  end if;

  v_mat := ltrim(upper(trim(coalesce(v_item.codigo_sap, ''))), '0');

  if v_mat <> '' then
    -- 1. RQBs vinculadas diretamente a ficha que contenham o material
    for v_r in
      select r.id, r.codigo, r.exportacao_id, r.doc_sap,
             bool_or(ri.doc_sap is not null) as item_doc_sap
        from public.alm_req_balcao r
        join public.alm_req_balcao_itens ri on ri.requisicao_id = r.id
       where r.origem = 'ficha_epi'
         and not r.excluido
         and (r.origem_id = v_ficha.id or (r.origem_id is null and r.origem_ref = v_ficha.codigo))
         and ltrim(upper(trim(ri.material)), '0') = v_mat
       group by r.id, r.codigo, r.exportacao_id, r.doc_sap
       order by r.codigo
    loop
      if v_r.exportacao_id is not null or v_r.doc_sap is not null or v_r.item_doc_sap then
        v_exportadas := v_exportadas || jsonb_build_array(jsonb_build_object(
          'codigo', v_r.codigo,
          'doc_sap', v_r.doc_sap,
          'tipo', 'RQB'
        ));
      else
        v_rqbs_abertas := v_rqbs_abertas || v_r.codigo;
      end if;
    end loop;

    -- 2. RSSs vinculadas a ficha que contenham o material (e suas RQBs)
    for v_s in
      select s.id, s.codigo, s.status
        from public.alm_solicitacao_extra s
       where s.origem = 'ficha_epi'
         and s.excluido_em is null
         and (s.origem_id = v_ficha.id or (s.origem_id is null and s.origem_ref = v_ficha.codigo))
         and exists (
           select 1 from jsonb_array_elements(coalesce(s.itens, '[]'::jsonb)) x
            where ltrim(upper(trim(coalesce(x->>'material', ''))), '0') = v_mat
         )
       order by s.codigo
    loop
      if exists (
        select 1
          from public.alm_req_balcao r
          join public.alm_req_balcao_itens ri on ri.requisicao_id = r.id
         where r.origem = 'sol_extra_sem_saldo'
           and r.origem_ref = v_s.codigo
           and not r.excluido
           and ltrim(upper(trim(ri.material)), '0') = v_mat
           and (r.exportacao_id is not null or r.doc_sap is not null or ri.doc_sap is not null)
      ) then
        for v_r in
          select distinct r.codigo, r.doc_sap
            from public.alm_req_balcao r
            join public.alm_req_balcao_itens ri on ri.requisicao_id = r.id
           where r.origem = 'sol_extra_sem_saldo'
             and r.origem_ref = v_s.codigo
             and not r.excluido
             and ltrim(upper(trim(ri.material)), '0') = v_mat
             and (r.exportacao_id is not null or r.doc_sap is not null or ri.doc_sap is not null)
           order by r.codigo
        loop
          v_exportadas := v_exportadas || jsonb_build_array(jsonb_build_object(
            'codigo', v_r.codigo || ' (' || v_s.codigo || ')',
            'doc_sap', v_r.doc_sap,
            'tipo', 'RQB_RSS'
          ));
        end loop;
      elsif v_s.status <> 'PENDENTE' then
        v_exportadas := v_exportadas || jsonb_build_array(jsonb_build_object(
          'codigo', v_s.codigo,
          'doc_sap', null,
          'tipo', 'RSS'
        ));
      else
        v_rss_abertas := v_rss_abertas || v_s.codigo;
      end if;
    end loop;

    -- 3. RQBs manuais regularizadas vinculadas a ficha que contenham o material
    for v_r in
      select distinct r.codigo, r.exportacao_id, r.doc_sap
        from public.ssma_fichas_epi_regularizacao g
        join public.alm_req_balcao r on r.id = g.requisicao_id
       where g.ficha_id = v_ficha.id
         and not r.excluido
         and ltrim(upper(trim(g.material)), '0') = v_mat
       order by r.codigo
    loop
      if v_r.exportacao_id is not null or v_r.doc_sap is not null then
        v_exportadas := v_exportadas || jsonb_build_array(jsonb_build_object(
          'codigo', v_r.codigo,
          'doc_sap', v_r.doc_sap,
          'tipo', 'RQB_REGULARIZACAO'
        ));
      elsif not (v_r.codigo = any(v_rqbs_abertas)) then
        v_rqbs_abertas := v_rqbs_abertas || v_r.codigo;
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'bloqueada', jsonb_array_length(v_exportadas) > 0,
    'rqbs_exportadas', v_exportadas,
    'rqbs_abertas', to_jsonb(v_rqbs_abertas),
    'rss_abertas', to_jsonb(v_rss_abertas)
  );
end;
$$;

revoke all on function public.ssma_ficha_epi_item_situacao_rqb(uuid) from public, anon;
grant execute on function public.ssma_ficha_epi_item_situacao_rqb(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Atualiza ssma_ficha_epi_remover_item: bloqueia se a RQB do item ja
-- foi exportada e garante retirada na RQB aberta.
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
  v_situacao jsonb;
  v_codigos_exp text;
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

  -- Trava obrigatoria: se a RQB (ou RSS/baixa) que contem este item ja foi
  -- exportada ao SAP, nao permite retirar da ficha antes de regularizar a baixa.
  v_situacao := public.ssma_ficha_epi_item_situacao_rqb(v_item.id);
  if coalesce((v_situacao ->> 'bloqueada')::boolean, false) then
    select string_agg(x ->> 'codigo', ', ')
      into v_codigos_exp
      from jsonb_array_elements(coalesce(v_situacao -> 'rqbs_exportadas', '[]'::jsonb)) x;
    raise exception 'Não é possível retirar "%" da ficha % porque a baixa (%) já foi exportada ao SAP. Regularize/estorne ou reabra a baixa no Almoxarifado antes de retirar o item da ficha de EPI.',
      v_item.descricao, v_ficha.codigo, coalesce(v_codigos_exp, 'RQB')
      using errcode = '23514';
  end if;

  select count(*)::int into v_total_itens
    from public.ssma_fichas_epi_itens
   where ficha_id = v_ficha.id;

  -- Se for o unico item da ficha (e sem RQB exportada), cancela a ficha inteira.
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
      'excluidas', coalesce(v_situacao -> 'rqbs_abertas', '[]'::jsonb) || coalesce(v_situacao -> 'rss_abertas', '[]'::jsonb),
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

  -- Retira o item tambem da RQB (e RSS) vinculadas ainda nao exportadas.
  v_mat := ltrim(upper(trim(coalesce(v_item.codigo_sap, ''))), '0');
  v_restante := v_item.quantidade;
  v_texto_motivo_rqb := 'Item ' || v_item.descricao || ' retirado da ficha ' || v_ficha.codigo || ': ' || v_motivo;

  if v_mat <> '' then
    -- A) Requisicoes no Balcao (RQB) vinculadas diretamente a ficha e nao exportadas
    perform set_config('sisten.rqb_ficha_sync', '1', true);
    for v_r in
      select * from public.alm_req_balcao
       where origem = 'ficha_epi' and not excluido and exportacao_id is null and doc_sap is null
         and (origem_id = v_ficha.id or (origem_id is null and origem_ref = v_ficha.codigo))
       order by created_at
       for update
    loop
      exit when v_restante <= 0;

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
         for update
      loop
        exit when v_restante <= 0;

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
               and not excluido and exportacao_id is null and doc_sap is null;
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
               and r.doc_sap is null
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

    -- C) RQB manual regularizada nao exportada vinculada a ficha
    if v_restante > 0 then
      perform set_config('sisten.rqb_ficha_sync', '1', true);
      for v_r in
        select distinct r.*
          from public.ssma_fichas_epi_regularizacao g
          join public.alm_req_balcao r on r.id = g.requisicao_id
         where g.ficha_id = v_ficha.id
           and not r.excluido and r.exportacao_id is null and r.doc_sap is null
           and ltrim(upper(trim(g.material)), '0') = v_mat
         order by r.created_at
         for update of r
      loop
        exit when v_restante <= 0;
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
            delete from public.ssma_fichas_epi_regularizacao where rqb_item_id = v_ri.id;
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
    end if;

    if cardinality(v_atualizadas) + cardinality(v_excluidas) > 0 then
      insert into public.alm_contingencias_eventos (acao, verificacao, referencia, resumo, detalhe, por_id, por_nome)
      values (
        'correcao',
        'ficha_item_removido',
        v_ficha.codigo,
        'Item retirado da ficha ' || v_ficha.codigo || ' (' || v_resumo_item || ')'
          || case when cardinality(v_atualizadas) > 0 then '; atualizada(s): ' || array_to_string(v_atualizadas, ', ') else '' end
          || case when cardinality(v_excluidas) > 0 then '; excluída(s): ' || array_to_string(v_excluidas, ', ') else '' end,
        jsonb_build_object(
          'item', v_resumo_item,
          'motivo', v_motivo,
          'atualizadas', to_jsonb(v_atualizadas),
          'excluidas', to_jsonb(v_excluidas),
          'estorno', '[]'::jsonb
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
