-- Retirada sem saldo (RSS) baixada DIRETO NO SAP: informar o documento e fechar.
--
-- Material que entra num depósito de consumo direto (ex.: 0050) e sai por
-- "BAIXA DIRETA" (221) não passa pela Requisição no Balcão: a RQB da RSS fica
-- esperando saldo que nunca vem. Ex.: RSS-051126-47 (torneira, sanduicheira,
-- película e capa Galaxy Tab), baixada em 06/11 pelos docs 4904107765 e
-- 4904107766, ainda pendente no SISTEN com a RQB-051126-10.
--
--  - alm_sol_extra_docs_sap_sugeridos: documentos de consumo do MB51 (201,
--    221, 241, 261, 281, 291) dos materiais que faltam, a partir da data da
--    retirada — a tela oferece como sugestão.
--  - alm_sol_extra_baixar_doc_sap: almoxarifado/admin informa o(s) documento(s)
--    (10 dígitos), a RSS fica REGULARIZADA com doc_sap, sem RQB, e a RQB
--    pendente é excluída.
--  - Contingência "Retirada regularizada sem requisição" ignora RSS com doc SAP.

create or replace function public.alm_sol_extra_docs_sap_sugeridos(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sol public.alm_solicitacao_extra;
  v_pend jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sem sessão' using errcode = '42501';
  end if;
  select * into v_sol from public.alm_solicitacao_extra where id = p_id;
  if not found or v_sol.tipo <> 'SEM_SALDO' then
    return '[]'::jsonb;
  end if;
  v_pend := public.alm_sol_extra_itens_pendentes(v_sol.codigo, v_sol.itens);

  return coalesce((
    with mats as (
      select distinct ltrim(trim(x->>'material'), '0') mat
        from jsonb_array_elements(coalesce(v_pend, '[]'::jsonb)) x
    ), mov as (
      select m.doc_material doc, min(m.data_lancamento) dt, max(m.tipo_movimento) tm,
             max(m.txt_tipo_movimento) txt_tm, max(m.texto_cabecalho_doc) txt, max(m.nome_usuario) usuario,
             jsonb_agg(distinct ltrim(m.material, '0')) materiais,
             count(distinct ltrim(m.material, '0')) n
        from public.sap_mb51_mov m
        join mats on mats.mat = ltrim(m.material, '0')
       where m.tipo_movimento in ('201', '221', '241', '261', '281', '291')
         and m.qtd_um_registro < 0
         and m.data_lancamento >= v_sol.data - 1
         and m.data_lancamento <= v_sol.data + 90
         and m.doc_material is not null
       group by m.doc_material
    )
    select jsonb_agg(jsonb_build_object(
             'doc', doc, 'data', dt, 'tipo', tm, 'tipo_texto', txt_tm, 'texto', txt,
             'usuario', usuario, 'materiais', materiais)
           order by n desc, dt, doc)
      from (select * from mov order by n desc, dt, doc limit 12) t
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.alm_sol_extra_docs_sap_sugeridos(uuid) from public, anon;
grant execute on function public.alm_sol_extra_docs_sap_sugeridos(uuid) to authenticated;

create or replace function public.alm_sol_extra_baixar_doc_sap(p_id uuid, p_doc_sap text, p_obs text default null)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sol public.alm_solicitacao_extra;
  v_docs text[];
  v_doc text;
  v_nome text;
  v_rqb public.alm_req_balcao;
  v_ultima text;
begin
  if auth.uid() is null then
    raise exception 'Sem sessão' using errcode = '42501';
  end if;
  if not exists (select 1 from public.core_perfis
                  where id = auth.uid()::text and ('admin' = any(roles) or sector_id = '2')) then
    raise exception 'Só o Almoxarifado (ou um admin) dá baixa nas retiradas sem saldo.' using errcode = '42501';
  end if;

  select array_agg(distinct d order by d) into v_docs
    from regexp_split_to_table(coalesce(p_doc_sap, ''), '[^0-9]+') d
   where d <> '';
  if coalesce(array_length(v_docs, 1), 0) = 0 then
    raise exception 'Informe o número do documento SAP da baixa.' using errcode = '22023';
  end if;
  foreach v_doc in array v_docs loop
    if length(v_doc) <> 10 then
      raise exception 'Documento SAP % inválido: são 10 dígitos (ex.: 4904107765).', v_doc using errcode = '22023';
    end if;
  end loop;

  select * into v_sol from public.alm_solicitacao_extra where id = p_id for update;
  if not found or v_sol.tipo <> 'SEM_SALDO' or v_sol.excluido_em is not null then
    raise exception 'Retirada sem saldo não encontrada.' using errcode = 'P0002';
  end if;
  if v_sol.status <> 'PENDENTE' then
    raise exception 'Retirada % já foi baixada.', v_sol.codigo using errcode = '22023';
  end if;

  select name into v_nome from public.core_perfis where id = (auth.uid())::text;

  -- A RQB pendente não vai mais ser confirmada: a saída já está no SAP.
  for v_rqb in
    select * from public.alm_req_balcao
     where origem = 'sol_extra_sem_saldo' and origem_ref = v_sol.codigo
       and pendente_confirmacao and not excluido
  loop
    update public.alm_req_balcao
       set excluido = true, excluido_em = now(), excluido_por = v_nome, updated_at = now()
     where id = v_rqb.id;
    perform public.alm_req_balcao_log(v_rqb.id, 'exclusao', '[]'::jsonb,
      format('Excluída: a %s foi baixada direto no SAP (doc. %s).', v_sol.codigo, array_to_string(v_docs, ', ')), v_nome);
  end loop;

  -- Baixa parcial anterior: a última requisição confirmada fica de referência.
  select codigo into v_ultima from public.alm_req_balcao
   where origem = 'sol_extra_sem_saldo' and origem_ref = v_sol.codigo
     and not excluido and not pendente_confirmacao
   order by confirmada_em desc nulls last, created_at desc limit 1;

  perform set_config('sisten.alm_sol_extra_rpc', '1', true);
  update public.alm_solicitacao_extra
     set status = 'REGULARIZADA',
         doc_sap = array_to_string(v_docs, ', '),
         requisicao_balcao_codigo = v_ultima,
         regularizacao_obs = concat_ws(' ',
           format('Baixa direta no SAP (doc. %s), sem Requisição no Balcão.', array_to_string(v_docs, ', ')),
           case when v_ultima is not null then format('Itens anteriores saíram na %s.', v_ultima) end,
           nullif(trim(coalesce(p_obs, '')), '')),
         regularizado_por = (auth.uid())::text,
         regularizado_por_nome = v_nome,
         regularizado_em = now()
   where id = p_id;
  perform set_config('sisten.alm_sol_extra_rpc', '', true);

  return v_sol.codigo;
end;
$function$;

revoke all on function public.alm_sol_extra_baixar_doc_sap(uuid, text, text) from public, anon;
grant execute on function public.alm_sol_extra_baixar_doc_sap(uuid, text, text) to authenticated;

do $$
declare
  d text; n text;
begin
  d := pg_get_functiondef('public.alm_contingencias_achados()'::regprocedure);
  n := replace(d, $x$and s.excluido_em is null and not s.baixa_ativo$x$,
                  $x$and s.excluido_em is null and not s.baixa_ativo and s.doc_sap is null$x$);
  if n = d then raise exception 'alm_contingencias_achados: filtro de baixa_ativo não encontrado'; end if;
  execute n;
end $$;
