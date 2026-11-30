-- Retirada sem saldo (RSS) com ATIVO (imobilizado).
--
-- Item de imobilizado (código SAP de 5 dígitos começando com 4 — ver
-- ehItemImobilizado em src/lib/solicitacoes.ts) não tem baixa de estoque: não
-- aparece na ZL0024 (0 linhas em 30/11/2026) e a Requisição no Balcão nunca
-- poderia ser confirmada. Ex.: RSS-191126-174 (46170, medidor de ponto de
-- orvalho) e RSS-271126-243 (42861, fragmentadora, junto de uma lanterna),
-- parados em "Aguardando saldo".
--
--  - Ativo não entra em Requisição no Balcão: a RQB da RSS nasce só com os
--    outros itens (e não nasce se todos são ativo), e alm_req_balcao_salvar
--    recusa ativo em qualquer requisição.
--  - Confirmada a RQB de uma RSS mista, a RSS fica REGULARIZADA e a observação
--    lista os ativos que saíram sem requisição.
--  - "Baixar Ativo" (alm_sol_extra_baixar_ativo): quando tudo o que falta
--    baixar na RSS é ativo, o almoxarifado encerra a RSS sem RQB
--    (baixa_ativo = true) e exclui a RQB pendente que tinha sobrado.
--  - Contingências: RSS só de ativo sem RQB e RSS encerrada por baixa de ativo
--    não são falha.

alter table public.alm_solicitacao_extra
  add column if not exists baixa_ativo boolean not null default false;

comment on column public.alm_solicitacao_extra.baixa_ativo is
  'RSS encerrada pelo "Baixar Ativo": o que faltava era ativo (imobilizado), regularizado sem Requisição no Balcão.';

create or replace function public.alm_codigo_imobilizado(p_material text)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(ltrim(regexp_replace(coalesce(p_material, ''), '\D', '', 'g'), '0') ~ '^4[0-9]{4}$', false);
$$;

comment on function public.alm_codigo_imobilizado(text) is
  'Código SAP de imobilizado (ativo): 5 dígitos significativos começando com 4. Espelha ehItemImobilizado.';

-- Itens da RQB da retirada: ativo fica de fora.
create or replace function public.alm_sol_extra_itens_rqb(p_itens jsonb, p_rqb uuid, p_manter jsonb DEFAULT '{}'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_item jsonb;
  v_ordem int := 0;
  v_mat text;
  v_dep text;
  v_dest text;
  v_saldo numeric;
  v_desc text;
  v_umb text;
  v_tipo text;
  v_dest_cab text;
  v_transf boolean;
begin
  select tipo_movimento, deposito_destino into v_tipo, v_dest_cab from public.alm_req_balcao where id = p_rqb;
  v_transf := coalesce(v_tipo, 'saida') = 'transferencia';

  delete from public.alm_req_balcao_itens where requisicao_id = p_rqb;
  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_mat := ltrim(upper(trim(v_item->>'material')), '0');
    -- Ativo (imobilizado) não sai por requisição: "Baixar Ativo" na retirada.
    if public.alm_codigo_imobilizado(v_mat) then
      continue;
    end if;
    v_ordem := v_ordem + 1;
    v_dest := case when v_transf
                   then coalesce(nullif(p_manter->v_mat->>'deposito_destino', ''), nullif(v_dest_cab, ''), '0105') end;
    v_dep := nullif(p_manter->v_mat->>'deposito', '');
    if v_dep is null then
      select s.deposito into v_dep from public.sap_zl0024_stk s
       where s.material = v_mat and s.quantidade > 0
         and lpad(s.deposito, 4, '0') <> '0105'
         and (v_dest is null or lpad(s.deposito, 4, '0') <> lpad(v_dest, 4, '0'))
       group by s.deposito order by sum(s.quantidade) desc limit 1;
    end if;
    v_dep := coalesce(v_dep, '0004');
    select coalesce(sum(quantidade), 0), max(txt_breve_material), max(umb) into v_saldo, v_desc, v_umb
      from public.sap_zl0024_stk where material = v_mat and lpad(deposito, 4, '0') = lpad(v_dep, 4, '0');
    insert into public.alm_req_balcao_itens
      (requisicao_id, ordem, material, descricao, unidade, quantidade, saldo_zl0024, aplicacao_pep, aplicacao, sem_saldo, deposito, deposito_destino)
    values
      (p_rqb, v_ordem, v_mat,
       coalesce(v_desc, nullif(trim(v_item->>'descricao'), ''), v_mat),
       coalesce(v_umb, nullif(trim(v_item->>'unidade'), ''), 'UN'),
       (v_item->>'quantidade')::numeric, v_saldo,
       case when v_transf then null else nullif(p_manter->v_mat->>'aplicacao_pep', '') end,
       case when v_transf then 'Transferência'
            else coalesce(nullif(p_manter->v_mat->>'aplicacao', ''), 'A definir na confirmação') end,
       v_saldo < (v_item->>'quantidade')::numeric, v_dep, v_dest);
  end loop;
  return v_ordem;
end;
$function$;

create or replace function public.alm_sol_extra_baixar_ativo(p_id uuid, p_obs text default null)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sol public.alm_solicitacao_extra;
  v_pend jsonb;
  v_nome text;
  v_rqb public.alm_req_balcao;
  v_ultima text;
  v_ativos text;
begin
  if auth.uid() is null then
    raise exception 'Sem sessão' using errcode = '42501';
  end if;
  if not exists (select 1 from public.core_perfis
                  where id = auth.uid()::text and ('admin' = any(roles) or sector_id = '2')) then
    raise exception 'Só o Almoxarifado (ou um admin) dá baixa nas retiradas sem saldo.' using errcode = '42501';
  end if;

  select * into v_sol from public.alm_solicitacao_extra where id = p_id for update;
  if not found or v_sol.tipo <> 'SEM_SALDO' or v_sol.excluido_em is not null then
    raise exception 'Retirada sem saldo não encontrada.' using errcode = 'P0002';
  end if;
  if v_sol.status <> 'PENDENTE' then
    raise exception 'Retirada % já foi baixada.', v_sol.codigo using errcode = '22023';
  end if;

  -- O que ainda falta baixar (tira o que saiu em baixa parcial).
  v_pend := public.alm_sol_extra_itens_pendentes(v_sol.codigo, v_sol.itens);
  if jsonb_array_length(coalesce(v_pend, '[]'::jsonb)) = 0
     or exists (select 1 from jsonb_array_elements(v_pend) x
                 where not public.alm_codigo_imobilizado(x->>'material')) then
    raise exception 'Retirada % ainda tem item que não é ativo (imobilizado) para baixar: use "Dar baixa".', v_sol.codigo
      using errcode = '22023';
  end if;
  select string_agg(ltrim(x->>'material', '0') || ' (' || coalesce(x->>'quantidade', '?') || ')', ', ')
    into v_ativos from jsonb_array_elements(v_pend) x;

  select name into v_nome from public.core_perfis where id = (auth.uid())::text;

  -- A RQB pendente só tinha ativo: nunca seria confirmada.
  for v_rqb in
    select * from public.alm_req_balcao
     where origem = 'sol_extra_sem_saldo' and origem_ref = v_sol.codigo
       and pendente_confirmacao and not excluido
  loop
    update public.alm_req_balcao
       set excluido = true, excluido_em = now(), excluido_por = v_nome, updated_at = now()
     where id = v_rqb.id;
    perform public.alm_req_balcao_log(v_rqb.id, 'exclusao', '[]'::jsonb,
      format('Excluída: o que faltava da %s era ativo (imobilizado), baixado sem requisição.', v_sol.codigo), v_nome);
  end loop;

  -- Baixa parcial anterior: a última requisição confirmada fica de referência.
  select codigo into v_ultima from public.alm_req_balcao
   where origem = 'sol_extra_sem_saldo' and origem_ref = v_sol.codigo
     and not excluido and not pendente_confirmacao
   order by confirmada_em desc nulls last, created_at desc limit 1;

  perform set_config('sisten.alm_sol_extra_rpc', '1', true);
  update public.alm_solicitacao_extra
     set status = 'REGULARIZADA',
         baixa_ativo = true,
         requisicao_balcao_codigo = v_ultima,
         regularizacao_obs = concat_ws(' ',
           format('Baixa de ativo (imobilizado) sem Requisição no Balcão: %s.', v_ativos),
           case when v_ultima is not null then format('Os demais itens saíram na %s.', v_ultima) end,
           nullif(trim(coalesce(p_obs, '')), '')),
         regularizado_por = (auth.uid())::text,
         regularizado_por_nome = v_nome,
         regularizado_em = now()
   where id = p_id;
  perform set_config('sisten.alm_sol_extra_rpc', '', true);

  return v_sol.codigo;
end;
$function$;

revoke all on function public.alm_sol_extra_baixar_ativo(uuid, text) from public, anon;
grant execute on function public.alm_sol_extra_baixar_ativo(uuid, text) to authenticated;

do $$
declare
  d text; n text;
begin
  -- baixa_ativo só nasce falso e só muda pela RPC.
  d := pg_get_functiondef('public.alm_sol_extra_antes_gravar()'::regprocedure);
  n := replace(d, $x$    new.requisicao_balcao_codigo := null;
    new.aprovacao_status$x$, $x$    new.requisicao_balcao_codigo := null;
    new.baixa_ativo := false;
    new.aprovacao_status$x$);
  if n = d then raise exception 'alm_sol_extra_antes_gravar: INSERT não encontrado'; end if;
  d := n;
  n := replace(d, $x$      or new.requisicao_balcao_codigo is distinct from old.requisicao_balcao_codigo
$x$, $x$      or new.requisicao_balcao_codigo is distinct from old.requisicao_balcao_codigo
      or new.baixa_ativo is distinct from old.baixa_ativo
$x$);
  if n = d then raise exception 'alm_sol_extra_antes_gravar: trava do UPDATE não encontrada'; end if;
  execute n;

  -- RQB da retirada: não nasce quando todos os itens são ativo.
  d := pg_get_functiondef('public.alm_sol_extra_criar_rqb(alm_solicitacao_extra)'::regprocedure);
  n := replace(d, $x$  if v_pep is not null then
    select coalesce(jsonb_object_agg$x$, $x$  if not exists (select 1 from jsonb_array_elements(coalesce(p_sol.itens, '[]'::jsonb)) x
                  where not public.alm_codigo_imobilizado(x->>'material')) then
    return null; -- só ativo: sai pelo "Baixar Ativo", sem requisição
  end if;

  if v_pep is not null then
    select coalesce(jsonb_object_agg$x$);
  if n = d then raise exception 'alm_sol_extra_criar_rqb: trecho do PEP não encontrado'; end if;
  execute n;

  -- Requisição no Balcão recusa ativo; RSS mista registra os ativos na regularização.
  d := pg_get_functiondef('public.alm_req_balcao_salvar(uuid,jsonb,jsonb)'::regprocedure);
  n := replace(d, $x$    if v_qtd is null or v_qtd <= 0 then
      raise exception 'Item %: quantidade precisa ser maior que zero.', v_mat;
    end if;
$x$, $x$    if v_qtd is null or v_qtd <= 0 then
      raise exception 'Item %: quantidade precisa ser maior que zero.', v_mat;
    end if;
    if public.alm_codigo_imobilizado(v_mat) then
      raise exception 'Item % é ativo (imobilizado) e não sai por Requisição no Balcão. Na retirada sem saldo, use "Baixar Ativo".', v_mat;
    end if;
$x$);
  if n = d then raise exception 'alm_req_balcao_salvar: validação de quantidade não encontrada'; end if;
  d := n;
  n := replace(d, $x$      regularizacao_obs = 'Requisição no balcão confirmada com saldo na ZL0024.'$x$,
                  $x$      regularizacao_obs = 'Requisição no balcão confirmada com saldo na ZL0024.'
        || coalesce((select ' Ativo (imobilizado) sem requisição: '
                            || string_agg(ltrim(x->>'material', '0') || ' (' || coalesce(x->>'quantidade', '?') || ')', ', ') || '.'
                       from public.alm_solicitacao_extra s2, jsonb_array_elements(s2.itens) x
                      where s2.codigo = v_old.origem_ref and s2.tipo = 'SEM_SALDO'
                        and public.alm_codigo_imobilizado(x->>'material')), '')$x$);
  if n = d then raise exception 'alm_req_balcao_salvar: regularização da RSS não encontrada'; end if;
  execute n;

  -- Contingências.
  d := pg_get_functiondef('public.alm_contingencias_achados()'::regprocedure);
  n := replace(d, $x$where s.tipo = 'SEM_SALDO' and s.status = 'REGULARIZADA' and s.excluido_em is null$x$,
                  $x$where s.tipo = 'SEM_SALDO' and s.status = 'REGULARIZADA' and s.excluido_em is null and not s.baixa_ativo$x$);
  if n = d then raise exception 'alm_contingencias_achados: rss_regularizada_sem_requisicao não encontrada'; end if;
  d := n;
  n := replace(d, $x$where s.tipo = 'SEM_SALDO' and s.excluido_em is null and s.status = 'PENDENTE' and s.codigo is not null$x$,
                  $x$where s.tipo = 'SEM_SALDO' and s.excluido_em is null and s.status = 'PENDENTE' and s.codigo is not null
       and exists (select 1 from jsonb_array_elements(coalesce(s.itens, '[]'::jsonb)) xa
                    where not public.alm_codigo_imobilizado(xa->>'material'))$x$);
  if n = d then raise exception 'alm_contingencias_achados: rss_sem_requisicao não encontrada'; end if;
  execute n;
end $$;
