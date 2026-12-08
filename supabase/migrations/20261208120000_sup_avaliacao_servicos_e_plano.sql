-- =====================================================================
-- Suprimentos › Ava. Fornecedor — Serviços/Contratos (FRM.SUP-0003) +
-- Plano de Desenvolvimento + segmentação Materiais × Serviços/Contratos
-- =====================================================================
-- 1) Amplia `sup_aval_frm.tipo` para aceitar 'MATERIAIS' (FRM.SUP-0005) e
--    'SERVICOS' (FRM.SUP-0003) e adiciona `plano_desenvolvimento` (jsonb).
-- 2) Atualiza `sup_aval_buscar_fornecedores` para incluir fornecedores com
--    contrato ativo em `sap_me3n_contrato` e indicar o segmento.
-- 3) Atualiza `sup_aval_painel` para separar automaticamente pedidos de
--    Materiais vs Serviços/Contratos (`tipo_doc_compra = 'ZP06'`, PO com
--    `contrato` preenchido ou contrato vigente na `sap_me3n_contrato`),
--    devolvendo a última avaliação FRM.SUP-0005 e FRM.SUP-0003 em paralelo.

-- ---------------------------------------------------------------------------
-- 1. Tabela sup_aval_frm: tipo SERVICOS + plano_desenvolvimento
-- ---------------------------------------------------------------------------
alter table public.sup_aval_frm
  drop constraint if exists sup_aval_frm_tipo_check;

alter table public.sup_aval_frm
  add constraint sup_aval_frm_tipo_check
  check (tipo in ('MATERIAIS', 'SERVICOS'));

alter table public.sup_aval_frm
  add column if not exists plano_desenvolvimento jsonb not null default '[]'::jsonb;

create index if not exists idx_sup_aval_frm_tipo
  on public.sup_aval_frm (tipo, data_avaliacao desc);

-- ---------------------------------------------------------------------------
-- 2. Busca de fornecedores: ZL0132 + contratos vigentes (ME3N)
-- ---------------------------------------------------------------------------
drop function if exists public.sup_aval_buscar_fornecedores(text, int);

create or replace function public.sup_aval_buscar_fornecedores(
  p_termo text,
  p_limite int default 20
)
returns table (
  fornecedor_codigo text,
  fornecedor_nome text,
  cnpj text,
  pedidos bigint,
  ultimo_pedido date,
  contratos bigint,
  segmento text
)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  with t as (
    select btrim(coalesce(p_termo, '')) as termo,
           regexp_replace(coalesce(p_termo, ''), '\D', '', 'g') as digitos
  ),
  po as (
    select z.fornecedor_codigo as cod,
           max(btrim(z.fornecedor_nome)) as nome,
           max(nullif(btrim(z.cnpj_fornecedor), '')) as cnpj,
           count(distinct z.doc_compra) as pedidos,
           max(z.data_doc) as ultimo_pedido,
           bool_or(
             not (
               upper(btrim(coalesce(z.tipo_doc_compra, ''))) = 'ZP06'
               or (nullif(btrim(coalesce(z.contrato, '')), '') is not null
                   and btrim(z.contrato) not in ('0', '—', '-'))
             )
           ) as tem_mat,
           bool_or(
             upper(btrim(coalesce(z.tipo_doc_compra, ''))) = 'ZP06'
             or (nullif(btrim(coalesce(z.contrato, '')), '') is not null
                 and btrim(z.contrato) not in ('0', '—', '-'))
           ) as tem_srv
      from public.sap_zl0132_po z
     where public.sup_aval_pode_acessar()
       and nullif(btrim(z.fornecedor_codigo), '') is not null
     group by z.fornecedor_codigo
  ),
  me3n_raw as (
    select case
             when btrim(m.fornecedor) ~ '^\d+\s+'
               then (regexp_match(btrim(m.fornecedor), '^(\d+)\s+(.+)$'))[1]
             else null
           end as cod,
           case
             when btrim(m.fornecedor) ~ '^\d+\s+'
               then btrim((regexp_match(btrim(m.fornecedor), '^(\d+)\s+(.+)$'))[2])
             else btrim(m.fornecedor)
           end as nome,
           m.documento_compras,
           case when m.data_documento ~ '^\d{4}-\d{2}-\d{2}$' then m.data_documento::date else null end as data_documento
      from public.sap_me3n_contrato m
     where public.sup_aval_pode_acessar()
       and coalesce(upper(btrim(m.codigo_eliminacao)), '') <> 'L'
       and nullif(btrim(m.fornecedor), '') is not null
  ),
  me3n as (
    select coalesce(cod, 'NOME:' || upper(nome)) as chave,
           max(cod) as cod,
           max(nome) as nome,
           count(distinct documento_compras) as contratos,
           max(data_documento) as ultimo_doc
      from me3n_raw
     group by coalesce(cod, 'NOME:' || upper(nome))
  ),
  unido as (
    select coalesce(po.cod, me3n.cod) as fornecedor_codigo,
           coalesce(po.nome, me3n.nome) as fornecedor_nome,
           po.cnpj,
           coalesce(po.pedidos, 0) as pedidos,
           greatest(po.ultimo_pedido, me3n.ultimo_doc) as ultimo_pedido,
           coalesce(me3n.contratos, 0) as contratos,
           case
             when coalesce(po.tem_mat, false) and (coalesce(po.tem_srv, false) or coalesce(me3n.contratos, 0) > 0) then 'AMBOS'
             when coalesce(po.tem_srv, false) or coalesce(me3n.contratos, 0) > 0 then 'SERVICOS'
             else 'MATERIAIS'
           end as segmento
      from po
      full join me3n on me3n.cod is not null and me3n.cod = po.cod
  )
  select u.fornecedor_codigo,
         u.fornecedor_nome,
         coalesce(u.cnpj, (
           select nullif(btrim(c.cnpj), '')
             from public.sup_fornecedores_contatos c
            where u.fornecedor_codigo is not null
              and btrim(coalesce(c.cod_vendor, '')) = u.fornecedor_codigo
              and nullif(btrim(c.cnpj), '') is not null
            limit 1
         )) as cnpj,
         u.pedidos,
         u.ultimo_pedido,
         u.contratos,
         u.segmento
    from unido u, t
   where public.sup_aval_pode_acessar()
     and nullif(btrim(u.fornecedor_nome), '') is not null
     and (
       t.termo = ''
       or u.fornecedor_nome ilike '%' || t.termo || '%'
       or u.fornecedor_codigo = t.termo
       or (length(t.digitos) >= 4 and regexp_replace(coalesce(u.cnpj, ''), '\D', '', 'g') like t.digitos || '%')
     )
   order by u.ultimo_pedido desc nulls last, u.fornecedor_nome asc
   limit greatest(1, least(coalesce(p_limite, 20), 50));
$$;

-- ---------------------------------------------------------------------------
-- 3. Painel segmentado: Materiais (FRM.SUP-0005) × Serviços/Contratos (FRM.SUP-0003)
-- ---------------------------------------------------------------------------
drop function if exists public.sup_aval_painel(date, date, text);
drop function if exists public.sup_aval_painel(date, date, text, text);

create or replace function public.sup_aval_painel(
  p_inicio date,
  p_fim date,
  p_fornecedor_codigo text default null,
  p_tipo text default null
)
returns table (
  chave text,
  fornecedor_codigo text,
  fornecedor_nome text,
  cnpj text,
  segmento text,
  pedidos bigint,
  itens bigint,
  valor numeric,
  pedidos_materiais bigint,
  valor_materiais numeric,
  pedidos_servicos bigint,
  valor_servicos numeric,
  contratos bigint,
  itens_entregues bigint,
  itens_no_prazo bigint,
  registros bigint,
  ocorrencias bigint,
  pedidos_com_ocorrencia bigint,
  por_categoria jsonb,
  por_tipo jsonb,
  estrelas_media numeric,
  ultimo_registro date,
  frm_codigo text,
  frm_nota numeric,
  frm_data date,
  frm_decisao text,
  frm_tipo text,
  frm_mat_codigo text,
  frm_mat_nota numeric,
  frm_mat_data date,
  frm_mat_decisao text,
  frm_srv_codigo text,
  frm_srv_nota numeric,
  frm_srv_data date,
  frm_srv_decisao text
)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  with filtro as (
    select nullif(btrim(p_fornecedor_codigo), '') as cod,
           case
             when upper(btrim(coalesce(p_tipo, ''))) in ('MATERIAIS', 'SERVICOS')
               then upper(btrim(p_tipo))
             else null
           end as tipo
  ),
  po_class as (
    select z.*,
           (
             upper(btrim(coalesce(z.tipo_doc_compra, ''))) = 'ZP06'
             or (nullif(btrim(coalesce(z.contrato, '')), '') is not null
                 and btrim(z.contrato) not in ('0', '—', '-'))
           ) as eh_srv
      from public.sap_zl0132_po z, filtro f
     where z.data_doc between p_inicio and p_fim
       and nullif(btrim(z.fornecedor_codigo), '') is not null
       and (f.cod is null or z.fornecedor_codigo = f.cod)
  ),
  compras_po as (
    select z.fornecedor_codigo as chave,
           max(btrim(z.fornecedor_nome)) as nome,
           max(nullif(btrim(z.cnpj_fornecedor), '')) as cnpj,
           count(distinct z.doc_compra) filter (
             where f.tipo is null
                or (f.tipo = 'MATERIAIS' and not z.eh_srv)
                or (f.tipo = 'SERVICOS' and z.eh_srv)
           ) as pedidos,
           count(*) filter (
             where f.tipo is null
                or (f.tipo = 'MATERIAIS' and not z.eh_srv)
                or (f.tipo = 'SERVICOS' and z.eh_srv)
           ) as itens,
           coalesce(sum(coalesce(z.valor_liquido, 0)) filter (
             where f.tipo is null
                or (f.tipo = 'MATERIAIS' and not z.eh_srv)
                or (f.tipo = 'SERVICOS' and z.eh_srv)
           ), 0) as valor,
           count(distinct z.doc_compra) filter (where not z.eh_srv) as pedidos_mat,
           coalesce(sum(coalesce(z.valor_liquido, 0)) filter (where not z.eh_srv), 0) as valor_mat,
           count(distinct z.doc_compra) filter (where z.eh_srv) as pedidos_srv,
           coalesce(sum(coalesce(z.valor_liquido, 0)) filter (where z.eh_srv), 0) as valor_srv,
           count(*) filter (
             where z.data_migo is not null and z.dt_remessa is not null
               and (f.tipo is null
                    or (f.tipo = 'MATERIAIS' and not z.eh_srv)
                    or (f.tipo = 'SERVICOS' and z.eh_srv))
           ) as entregues,
           count(*) filter (
             where z.data_migo is not null and z.dt_remessa is not null and z.data_migo <= z.dt_remessa
               and (f.tipo is null
                    or (f.tipo = 'MATERIAIS' and not z.eh_srv)
                    or (f.tipo = 'SERVICOS' and z.eh_srv))
           ) as no_prazo
      from po_class z, filtro f
     group by z.fornecedor_codigo
  ),
  me3n_raw as (
    select case
             when btrim(m.fornecedor) ~ '^\d+\s+'
               then (regexp_match(btrim(m.fornecedor), '^(\d+)\s+(.+)$'))[1]
             else null
           end as cod,
           case
             when btrim(m.fornecedor) ~ '^\d+\s+'
               then btrim((regexp_match(btrim(m.fornecedor), '^(\d+)\s+(.+)$'))[2])
             else btrim(m.fornecedor)
           end as nome,
           m.documento_compras,
           coalesce(m.valor_liquido_pedido, m.valor_efetivo, 0) as valor_item
      from public.sap_me3n_contrato m
     where coalesce(upper(btrim(m.codigo_eliminacao)), '') <> 'L'
       and nullif(btrim(m.fornecedor), '') is not null
       and (not (coalesce(m.fim_validade, '') ~ '^\d{4}-\d{2}-\d{2}$') or m.fim_validade::date >= p_inicio)
       and (not (coalesce(m.inicio_validade, '') ~ '^\d{4}-\d{2}-\d{2}$') or m.inicio_validade::date <= p_fim)
  ),
  me3n as (
    select coalesce(r.cod, 'NOME:' || upper(r.nome)) as chave,
           max(r.cod) as cod,
           max(r.nome) as nome,
           count(distinct r.documento_compras) as contratos,
           coalesce(sum(r.valor_item), 0) as valor_contrato
      from me3n_raw r, filtro f
     where (f.cod is null or r.cod = f.cod)
     group by coalesce(r.cod, 'NOME:' || upper(r.nome))
  ),
  compras as (
    select coalesce(p.chave, m.chave) as chave,
           coalesce(p.chave, m.cod) as cod,
           coalesce(p.nome, m.nome) as nome,
           p.cnpj,
           coalesce(p.pedidos, 0) as pedidos,
           coalesce(p.itens, 0) as itens,
           coalesce(p.valor, 0) as valor,
           coalesce(p.pedidos_mat, 0) as pedidos_mat,
           coalesce(p.valor_mat, 0) as valor_mat,
           coalesce(p.pedidos_srv, 0) as pedidos_srv,
           case
             when coalesce(p.valor_srv, 0) > 0 then p.valor_srv
             else coalesce(m.valor_contrato, 0)
           end as valor_srv,
           coalesce(m.contratos, 0) as contratos,
           coalesce(p.entregues, 0) as entregues,
           coalesce(p.no_prazo, 0) as no_prazo
      from compras_po p
      full join me3n m on m.chave = p.chave
  ),
  regs as (
    select coalesce(nullif(btrim(o.fornecedor_codigo), ''), 'NOME:' || upper(btrim(o.fornecedor_nome))) as chave, o.*
      from public.sup_aval_ocorrencias o, filtro f
     where o.excluido_em is null
       and o.data_registro between p_inicio and p_fim
       and (f.cod is null or o.fornecedor_codigo = f.cod)
  ),
  oc as (
    select r.chave,
           max(r.fornecedor_nome) as nome,
           max(r.fornecedor_codigo) as cod,
           max(r.fornecedor_cnpj) as cnpj,
           count(*) as registros,
           sum(jsonb_array_length(r.ocorrencias)) as ocorrencias,
           count(distinct nullif(btrim(r.nro_pedido), '')) as pedidos_oc,
           avg(r.estrelas) as estrelas,
           max(r.data_registro) as ultimo
      from regs r
     group by r.chave
  ),
  itens as (
    select r.chave, e ->> 'categoria' as categoria, e ->> 'tipo' as tipo
      from regs r cross join lateral jsonb_array_elements(r.ocorrencias) e
  ),
  cat as (
    select chave, jsonb_object_agg(categoria, n) as por_categoria
      from (select chave, coalesce(categoria, 'OUTROS') as categoria, count(*) as n from itens group by 1, 2) s
     group by chave
  ),
  tip as (
    select chave, jsonb_object_agg(tipo, n) as por_tipo
      from (select chave, coalesce(tipo, 'OUTRA') as tipo, count(*) as n from itens group by 1, 2) s
     group by chave
  ),
  frm_base as (
    select coalesce(nullif(btrim(f.fornecedor_codigo), ''), 'NOME:' || upper(btrim(f.fornecedor_nome))) as chave,
           f.*
      from public.sup_aval_frm f
     where f.excluido_em is null
  ),
  frm_ult as (
    select distinct on (f.chave)
           f.chave, f.codigo, f.nota_final, f.data_avaliacao, f.decisao, f.tipo
      from frm_base f, filtro flt
     where flt.tipo is null or f.tipo = flt.tipo
     order by f.chave, f.data_avaliacao desc, f.created_at desc
  ),
  frm_mat as (
    select distinct on (f.chave)
           f.chave, f.codigo, f.nota_final, f.data_avaliacao, f.decisao
      from frm_base f
     where f.tipo = 'MATERIAIS'
     order by f.chave, f.data_avaliacao desc, f.created_at desc
  ),
  frm_srv as (
    select distinct on (f.chave)
           f.chave, f.codigo, f.nota_final, f.data_avaliacao, f.decisao
      from frm_base f
     where f.tipo = 'SERVICOS'
     order by f.chave, f.data_avaliacao desc, f.created_at desc
  ),
  base as (
    select coalesce(c.chave, oc.chave) as chave,
           coalesce(c.cod, oc.cod) as cod,
           coalesce(c.nome, oc.nome) as nome,
           coalesce(c.cnpj, oc.cnpj) as cnpj,
           coalesce(c.pedidos, 0) as pedidos,
           coalesce(c.itens, 0) as itens,
           coalesce(c.valor, 0) as valor,
           coalesce(c.pedidos_mat, 0) as pedidos_mat,
           coalesce(c.valor_mat, 0) as valor_mat,
           coalesce(c.pedidos_srv, 0) as pedidos_srv,
           coalesce(c.valor_srv, 0) as valor_srv,
           coalesce(c.contratos, 0) as contratos,
           coalesce(c.entregues, 0) as entregues,
           coalesce(c.no_prazo, 0) as no_prazo,
           oc.registros, oc.ocorrencias, oc.pedidos_oc, oc.estrelas, oc.ultimo
      from compras c
      full join oc on oc.chave = c.chave
  ),
  classificado as (
    select b.*,
           case
             when b.pedidos_mat > 0 and (b.pedidos_srv > 0 or b.contratos > 0) then 'AMBOS'
             when b.pedidos_srv > 0 or b.contratos > 0 then 'SERVICOS'
             else 'MATERIAIS'
           end as segmento
      from base b
  )
  select b.chave,
         b.cod,
         b.nome,
         coalesce(b.cnpj, (
           select nullif(btrim(ct.cnpj), '')
             from public.sup_fornecedores_contatos ct
            where b.cod is not null
              and btrim(coalesce(ct.cod_vendor, '')) = b.cod
              and nullif(btrim(ct.cnpj), '') is not null
            limit 1
         )) as cnpj,
         b.segmento,
         b.pedidos,
         b.itens,
         b.valor,
         b.pedidos_mat,
         b.valor_mat,
         b.pedidos_srv,
         b.valor_srv,
         b.contratos,
         b.entregues,
         b.no_prazo,
         coalesce(b.registros, 0),
         coalesce(b.ocorrencias, 0),
         coalesce(b.pedidos_oc, 0),
         coalesce(cat.por_categoria, '{}'::jsonb),
         coalesce(tip.por_tipo, '{}'::jsonb),
         round(b.estrelas, 2),
         b.ultimo,
         frm_ult.codigo,
         frm_ult.nota_final,
         frm_ult.data_avaliacao,
         frm_ult.decisao,
         frm_ult.tipo,
         frm_mat.codigo,
         frm_mat.nota_final,
         frm_mat.data_avaliacao,
         frm_mat.decisao,
         frm_srv.codigo,
         frm_srv.nota_final,
         frm_srv.data_avaliacao,
         frm_srv.decisao
    from classificado b
    cross join filtro flt
    left join cat on cat.chave = b.chave
    left join tip on tip.chave = b.chave
    left join frm_ult on frm_ult.chave = b.chave
    left join frm_mat on frm_mat.chave = b.chave
    left join frm_srv on frm_srv.chave = b.chave
   where public.sup_aval_pode_acessar()
     and (
       flt.tipo is null
       or (flt.tipo = 'MATERIAIS' and (b.pedidos_mat > 0 or b.ocorrencias > 0))
       or (flt.tipo = 'SERVICOS' and (b.pedidos_srv > 0 or b.contratos > 0 or b.ocorrencias > 0))
     );
$$;

revoke all on function public.sup_aval_buscar_fornecedores(text, int) from public, anon;
revoke all on function public.sup_aval_painel(date, date, text, text) from public, anon;
grant execute on function public.sup_aval_buscar_fornecedores(text, int) to authenticated;
grant execute on function public.sup_aval_painel(date, date, text, text) to authenticated;
