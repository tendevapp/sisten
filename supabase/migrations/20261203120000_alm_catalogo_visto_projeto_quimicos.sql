-- Cadastro de Itens: código de projeto (100000…) guardado em Químicos (0200)
-- ou Segregados (0300) entra no catálogo.
--
-- As tintas e diluentes da pintura das torres (HEMPADUR epóxi, HEMPATHANE PU,
-- agentes de cura, thinner Hempel) têm código de projeto, mas ficam no
-- almoxarifado de químicos (posição 200.TINTAS) e precisam de foto, etiqueta e
-- contagem. O gatilho descartava todo 100000…, então o item sumia do catálogo
-- quando saía do 0200. Mesma regra no front: `projetoForaDoCatalogo`
-- (src/lib/almoxCatalogoApi.ts).

create or replace function public.alm_catalogo_material_visto_registrar()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  insert into public.alm_catalogo_material_visto
    (codigo_sap, descricao, texto_tecnico, grp_mercad, grupo_mercadorias, umb, primeiro_visto_em, ultimo_visto_em)
  select distinct on (btrim(material::text))
         btrim(material::text),
         nullif(btrim(txt_breve_material::text), ''),
         nullif(btrim(texto_pedido_compra::text), ''),
         nullif(btrim(grp_mercad::text), ''),
         nullif(btrim(grupo_mercadorias::text), ''),
         nullif(btrim(umb::text), ''),
         now(), now()
    from novas
   where btrim(coalesce(material::text, '')) <> ''
     and coalesce(quantidade, 0) > 0
     and lpad(btrim(coalesce(deposito::text, '')), 4, '0') <> '0105'
     and (ltrim(btrim(material::text), '0') not like '100000%'
          or lpad(btrim(coalesce(deposito::text, '')), 4, '0') in ('0200', '0300'))
   order by btrim(material::text), quantidade desc
  on conflict (codigo_sap) do update set
    descricao = coalesce(excluded.descricao, alm_catalogo_material_visto.descricao),
    texto_tecnico = coalesce(excluded.texto_tecnico, alm_catalogo_material_visto.texto_tecnico),
    grp_mercad = coalesce(excluded.grp_mercad, alm_catalogo_material_visto.grp_mercad),
    grupo_mercadorias = coalesce(excluded.grupo_mercadorias, alm_catalogo_material_visto.grupo_mercadorias),
    umb = coalesce(excluded.umb, alm_catalogo_material_visto.umb),
    ultimo_visto_em = excluded.ultimo_visto_em;
  return null;
end;
$function$;

-- Retroativo: código de projeto que já passou por 0200/0300 (MB51) ou está lá
-- hoje (ZL0024). Descrição da ZL0024 quando o material ainda aparece nela
-- (em qualquer depósito), senão da MB51.
with candidatos as (
  select distinct btrim(material::text) as codigo_sap
    from public.mb51_mov_estoque
   where ltrim(btrim(material::text), '0') like '100000%'
     and lpad(btrim(coalesce(deposito::text, '')), 4, '0') in ('0200', '0300')
  union
  select distinct btrim(material::text)
    from public.sap_zl0024_stk
   where ltrim(btrim(material::text), '0') like '100000%'
     and lpad(btrim(coalesce(deposito::text, '')), 4, '0') in ('0200', '0300')
     and coalesce(quantidade, 0) > 0
),
dados as (
  select c.codigo_sap,
         coalesce(z.txt_breve_material, m.texto_breve_material) as descricao,
         z.texto_pedido_compra as texto_tecnico,
         z.grp_mercad,
         z.grupo_mercadorias,
         coalesce(z.umb, m.unid_medida_basica) as umb
    from candidatos c
    left join lateral (
      select nullif(btrim(s.txt_breve_material::text), '') as txt_breve_material,
             nullif(btrim(s.texto_pedido_compra::text), '') as texto_pedido_compra,
             nullif(btrim(s.grp_mercad::text), '') as grp_mercad,
             nullif(btrim(s.grupo_mercadorias::text), '') as grupo_mercadorias,
             nullif(btrim(s.umb::text), '') as umb
        from public.sap_zl0024_stk s
       where btrim(s.material::text) = c.codigo_sap
       order by (lpad(btrim(coalesce(s.deposito::text, '')), 4, '0') in ('0200', '0300')) desc, s.quantidade desc
       limit 1
    ) z on true
    left join lateral (
      select nullif(btrim(b.texto_breve_material::text), '') as texto_breve_material,
             nullif(btrim(b.unid_medida_basica::text), '') as unid_medida_basica
        from public.mb51_mov_estoque b
       where btrim(b.material::text) = c.codigo_sap
       order by b.data_lancamento desc nulls last
       limit 1
    ) m on true
)
insert into public.alm_catalogo_material_visto
  (codigo_sap, descricao, texto_tecnico, grp_mercad, grupo_mercadorias, umb, primeiro_visto_em, ultimo_visto_em)
select codigo_sap, descricao, texto_tecnico, grp_mercad, grupo_mercadorias, umb, now(), now()
  from dados
on conflict (codigo_sap) do nothing;
