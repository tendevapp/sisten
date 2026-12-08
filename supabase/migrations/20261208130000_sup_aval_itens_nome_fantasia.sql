-- Ava. Fornecedor: ficha do fornecedor mostra o nome fantasia e a lista do que
-- foi comprado (PO, RM e descrição do item da ZL0132) para o comprador
-- reconhecer o fornecedor pelo que ele fornece, não só pela razão social.

-- Itens comprados do fornecedor no período (data do PO), um por linha da ZL0132.
create or replace function public.sup_aval_itens_fornecedor(
  p_fornecedor_codigo text,
  p_inicio date,
  p_fim date
)
returns table (
  nro_pedido text,
  item text,
  rm text,
  data_pedido date,
  material text,
  descricao text,
  qtd numeric,
  unidade text,
  valor numeric,
  dt_remessa date,
  data_migo date,
  requisitante text,
  servico boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select z.doc_compra,
         nullif(btrim(z.item), ''),
         nullif(btrim(z.reqc), ''),
         z.data_doc,
         nullif(btrim(z.material), ''),
         btrim(z.txt_breve),
         z.qtd_pedido::numeric,
         nullif(btrim(z.unidade_medida_pedido), ''),
         coalesce(z.valor_liquido, 0)::numeric,
         z.dt_remessa,
         z.data_migo,
         nullif(btrim(z.requisitante), ''),
         (upper(btrim(coalesce(z.tipo_doc_compra, ''))) = 'ZP06'
           or (nullif(btrim(coalesce(z.contrato, '')), '') is not null
               and btrim(z.contrato) not in ('0', '—', '-')))
    from public.sap_zl0132_po z
   where public.sup_aval_pode_acessar()
     and nullif(btrim(p_fornecedor_codigo), '') is not null
     and z.fornecedor_codigo = btrim(p_fornecedor_codigo)
     and z.data_doc between p_inicio and p_fim
     and nullif(btrim(z.doc_compra), '') is not null
   order by z.data_doc desc nulls last, z.doc_compra desc, lpad(coalesce(z.item, ''), 6, '0')
   limit 500;
$$;

revoke all on function public.sup_aval_itens_fornecedor(text, date, date) from public, anon;
grant execute on function public.sup_aval_itens_fornecedor(text, date, date) to authenticated;

-- Nome fantasia do cadastro de contatos (código SAP; na falta, pelo CNPJ).
create or replace function public.sup_aval_nome_fantasia(
  p_fornecedor_codigo text,
  p_cnpj text
)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select nullif(btrim(c.nome_fantasia), '')
    from public.sup_fornecedores_contatos c
   where public.sup_aval_pode_acessar()
     and nullif(btrim(c.nome_fantasia), '') is not null
     and (
       (nullif(btrim(p_fornecedor_codigo), '') is not null
         and ltrim(btrim(c.cod_vendor), '0') = ltrim(btrim(p_fornecedor_codigo), '0'))
       or (length(regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g')) = 14
         and regexp_replace(coalesce(c.cnpj, ''), '\D', '', 'g') = regexp_replace(p_cnpj, '\D', '', 'g'))
     )
   order by (ltrim(btrim(c.cod_vendor), '0') = ltrim(btrim(coalesce(p_fornecedor_codigo, '')), '0')) desc,
            c.updated_at desc nulls last
   limit 1;
$$;

revoke all on function public.sup_aval_nome_fantasia(text, text) from public, anon;
grant execute on function public.sup_aval_nome_fantasia(text, text) to authenticated;
