-- Inventário Cíclico, Ctrl+K e Cadastro de Itens: saldo = soma dos depósitos,
-- menos 0105 (Transferência Produção), 0006 (ajuste sistêmico do inventário) e
-- 0090 (depósito virtual de faturamento dos tramos).
--
-- Antes o inventário comparava a contagem com o saldo de UM depósito: o
-- 1324679 (INV-281126-03) tinha 7 no 0002 e 15 no 1000 (recebimento), a
-- prateleira tinha 22 e a contagem divergiu. Agora o item é o material:
--  - alm_inv_saldo_zl0024 soma todos os depósitos que contam;
--  - alm_inv_inserir_itens recusa depósito de fora e não repete o material no
--    mesmo inventário;
--  - a reserva de um material vale para qualquer depósito dele (seleção nova e
--    item novo; itens já abertos em dois depósitos seguem como estão);
--  - pendências de movimentação valem para qualquer depósito que conta.
-- O Cadastro de Itens calcula no aparelho (DEPOSITOS_EXCLUIDOS_SALDO_CATALOGO).

create or replace function public.alm_inv_deposito_conta(p_deposito text)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select lpad(trim(coalesce(p_deposito, '')), 4, '0') not in ('0105', '0006', '0090');
$$;

comment on function public.alm_inv_deposito_conta(text) is
  'Depósito entra no saldo do almoxarifado (inventário, Ctrl+K)? Fora: 0105, 0006, 0090. Espelha DEPOSITOS_FORA_DO_INVENTARIO.';

-- p_deposito fica na assinatura (chamadores existentes), mas não restringe mais.
create or replace function public.alm_inv_saldo_zl0024(p_material text, p_deposito text)
returns numeric
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(sum(quantidade), 0)
    from public.sap_zl0024_stk
   where material = p_material
     and public.alm_inv_deposito_conta(deposito);
$$;

create or replace function public.alm_inv_inserir_itens(p_inventario uuid, p_itens jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_item jsonb; v_mat text; v_dep text; v_ordem int; v_est record; v_n int := 0;
begin
  select coalesce(max(ordem), 0) into v_ordem from public.alm_inventario_itens where inventario_id = p_inventario;
  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_mat := trim(v_item->>'material');
    v_dep := lpad(trim(v_item->>'deposito'), 4, '0');
    if coalesce(v_mat, '') = '' or coalesce(trim(v_item->>'deposito'), '') = '' then
      raise exception 'Item sem material ou depósito.';
    end if;
    if not public.alm_inv_deposito_conta(v_dep) then
      raise exception 'Depósito % não entra no inventário (0105, 0006 e 0090 ficam fora).', v_dep;
    end if;
    select max(txt_breve_material) as descricao, max(umb) as umb, count(*) as n
      into v_est
      from public.sap_zl0024_stk
     where material = v_mat and lpad(deposito, 4, '0') = v_dep;
    if v_est.n = 0 then
      raise exception 'Material % não consta na ZL0024 do depósito %.', v_mat, v_dep;
    end if;
    -- O item é o material: o mesmo material em outro depósito já está coberto.
    if exists (select 1 from public.alm_inventario_itens
                where inventario_id = p_inventario
                  and regexp_replace(trim(material), '^0+', '') = regexp_replace(v_mat, '^0+', '')) then
      continue;
    end if;
    v_ordem := v_ordem + 1;
    insert into public.alm_inventario_itens (inventario_id, ordem, material, descricao, unidade, deposito, classe)
    values (p_inventario, v_ordem, v_mat, v_est.descricao, v_est.umb, v_dep, nullif(v_item->>'classe', ''));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;

-- Reserva do item: além da chave material × depósito, item NOVO não entra se o
-- material está reservado em outro depósito (outra seleção ou inventário).
-- Atualização de item já aberto não checa o material: há inventários abertos
-- antes desta regra com o mesmo material em dois depósitos.
create or replace function public.alm_inv_sincronizar_reserva_item()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare v_inv public.alm_inventarios; v_r public.alm_inv_reservas; v_mat text; v_dep text; v_sessao text;
begin
  perform pg_advisory_xact_lock(hashtext('alm_inv_reservas'));
  select * into v_inv from public.alm_inventarios where id=new.inventario_id;
  if new.status not in ('pendente','aguardando_decisao') or v_inv.excluido or v_inv.status<>'aberto' then
    delete from public.alm_inv_reservas where item_id=new.id;
    return new;
  end if;
  v_mat := regexp_replace(trim(new.material),'^0+',''); v_dep := lpad(trim(new.deposito),4,'0');
  v_sessao := nullif(current_setting('sisten.inv_reserva_sessao',true),'');
  if tg_op = 'INSERT' and exists(
    select 1 from public.alm_inv_reservas r
     where r.material=v_mat and r.deposito<>v_dep and r.item_id is distinct from new.id
       and (r.item_id is not null or (r.expira_em>clock_timestamp() and (
         r.usuario_id is distinct from auth.uid() or r.sessao::text is distinct from v_sessao)))) then
    raise exception 'Material % já está reservado em outra seleção ou inventário (outro depósito).',new.material;
  end if;
  select * into v_r from public.alm_inv_reservas where material=v_mat and deposito=v_dep for update;
  if found and v_r.item_id is distinct from new.id
    and (v_r.item_id is not null or (v_r.expira_em>clock_timestamp() and (
      v_r.usuario_id is distinct from auth.uid() or v_r.sessao::text is distinct from v_sessao))) then
    raise exception 'Item % / depósito % já está reservado em outra seleção ou inventário.',new.material,new.deposito;
  end if;
  -- Libera a chave anterior se um operador autorizado corrigiu material/depósito.
  delete from public.alm_inv_reservas where item_id=new.id and (material<>v_mat or deposito<>v_dep);
  insert into public.alm_inv_reservas(material,deposito,item_id,inventario_id,usuario_id)
  values(v_mat,v_dep,new.id,new.inventario_id,v_inv.criado_por_id)
  on conflict(material,deposito) do update set item_id=excluded.item_id,inventario_id=excluded.inventario_id,usuario_id=excluded.usuario_id,sessao=null,expira_em=null;
  return new;
end;
$function$;

-- Seleção: reservar um material conflita com reserva dele em qualquer depósito.
create or replace function public.alm_inv_definir_reserva(p_sessao uuid, p_itens jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare v_r record; v_atual public.alm_inv_reservas; v_nome text;
begin
  if not public.alm_inv_pode_operar() then raise exception 'Sem acesso ao inventário.'; end if;
  if p_sessao is null or jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens)>10000 then raise exception 'Seleção inválida.'; end if;
  if exists(select 1 from jsonb_array_elements(p_itens) x where nullif(trim(x->>'material'),'') is null or nullif(trim(x->>'deposito'),'') is null) then raise exception 'Item sem material ou depósito.'; end if;
  perform pg_advisory_xact_lock(hashtext('alm_inv_reservas'));
  delete from public.alm_inv_reservas where item_id is null and expira_em<=clock_timestamp();
  for v_r in select distinct regexp_replace(trim(x->>'material'),'^0+','') material,lpad(trim(x->>'deposito'),4,'0') deposito from jsonb_array_elements(p_itens) x order by 1,2 loop
    if v_r.material='' or v_r.deposito !~ '^[0-9]{4}$' then raise exception 'Material ou depósito inválido.'; end if;
    select * into v_atual from public.alm_inv_reservas r
     where r.material=v_r.material
       and (r.item_id is not null or r.usuario_id is distinct from auth.uid() or r.sessao is distinct from p_sessao)
     order by (r.deposito=v_r.deposito) desc
     limit 1;
    if found then
      select coalesce(p.name,v.criado_por_nome,'outro inventário') into v_nome from public.alm_inv_reservas r
        left join public.profiles p on p.id=r.usuario_id::text left join public.alm_inventarios v on v.id=r.inventario_id
        where r.material=v_atual.material and r.deposito=v_atual.deposito;
      raise exception 'Material % já reservado por %. Atualize a seleção.',v_r.material,v_nome;
    end if;
    insert into public.alm_inv_reservas(material,deposito,sessao,usuario_id,expira_em)
    values(v_r.material,v_r.deposito,p_sessao,auth.uid(),clock_timestamp()+interval '120 seconds')
    on conflict(material,deposito) do update set expira_em=excluded.expira_em;
  end loop;
  delete from public.alm_inv_reservas r where r.item_id is null and r.sessao=p_sessao and r.usuario_id=auth.uid()
    and not exists(select 1 from jsonb_array_elements(p_itens) x where regexp_replace(trim(x->>'material'),'^0+','')=r.material and lpad(trim(x->>'deposito'),4,'0')=r.deposito);
  return public.alm_inv_listar_reservas(p_sessao);
end;
$function$;

-- Funções longas: troca só o filtro de depósito, conferindo que o trecho existe.
do $$
declare
  d text; n text;
begin
  -- Contagem: pendência de qualquer depósito que conta.
  d := pg_get_functiondef('public.alm_inv_registrar_contagem_auditada(uuid,numeric,text,date,text,text,text,text,uuid,timestamptz,boolean)'::regprocedure);
  n := replace(d, $x$and (p.deposito is null or lpad(p.deposito, 4, '0') = lpad(v_i.deposito, 4, '0'));$x$,
                  $x$and (p.deposito is null or public.alm_inv_deposito_conta(p.deposito));$x$);
  if n = d then raise exception 'alm_inv_registrar_contagem_auditada: filtro de depósito não encontrado'; end if;
  execute n;

  -- Contexto (pendências do escopo).
  d := pg_get_functiondef('public.alm_inv_contexto_auditoria(uuid)'::regprocedure);
  n := replace(d, $x$and (p.deposito is null or lpad(p.deposito,4,'0')=lpad(i.deposito,4,'0'))$x$,
                  $x$and (p.deposito is null or public.alm_inv_deposito_conta(p.deposito))$x$);
  if n = d then raise exception 'alm_inv_contexto_auditoria: filtro de depósito não encontrado'; end if;
  execute n;

  -- Liberação da rodada: material presente na ZL0024 e pendências, por material.
  d := pg_get_functiondef('public.alm_inv_liberar_preparacao(uuid,timestamptz,boolean,text)'::regprocedure);
  n := replace(d, $x$s.material=i.material and lpad(s.deposito,4,'0')=lpad(i.deposito,4,'0')$x$,
                  $x$s.material=i.material and public.alm_inv_deposito_conta(s.deposito)$x$);
  if n = d then raise exception 'alm_inv_liberar_preparacao: checagem da ZL0024 não encontrada'; end if;
  d := n;
  n := replace(d, $x$(p.deposito is null or lpad(p.deposito,4,'0')=lpad(i.deposito,4,'0'))$x$,
                  $x$(p.deposito is null or public.alm_inv_deposito_conta(p.deposito))$x$);
  if n = d then raise exception 'alm_inv_liberar_preparacao: filtro de pendências não encontrado'; end if;
  execute n;

  -- Ctrl+K / QR (situação do material): saldo e depósitos sem 0105, 0006, 0090.
  d := pg_get_functiondef('public.alm_situacao_material(text)'::regprocedure);
  n := regexp_replace(d, 'where material = v_mat(\s+)group by 1(\s+)\)',
                         'where material = v_mat and public.alm_inv_deposito_conta(deposito)\1group by 1\2)');
  if n = d then raise exception 'alm_situacao_material: CTE estoque não encontrada'; end if;
  execute n;
end $$;
