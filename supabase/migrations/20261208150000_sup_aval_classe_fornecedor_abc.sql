-- Ava. Fornecedor: tipo do fornecedor A / B / C, conforme o procedimento.
--
--  A — materiais estruturais, aplicados na torre (chapas, door frame,
--      eletrocalhas, escadas, flange, internos elétricos/mecânicos/soldáveis,
--      lona, olhais, placa de identificação, tintas);
--  B — consumíveis de suporte à produção e itens de segurança (discos, arame,
--      eletrodo, EPI, peças de máquinas, medidores, içamento...);
--  C — improdutivos: administrativo, serviços gerais (alimentação, limpeza),
--      ambulatório.
--
-- Cada item de PO (ZL0132) ganha um tipo pela descrição e pela classe de
-- avaliação SAP do material; o fornecedor fica com o tipo mais crítico do que
-- forneceu no período (A > B > C). O comprador pode fixar o tipo à mão
-- (sup_aval_fornecedor_classe), que vale sobre o automático.

create or replace function public.sup_aval_classe_item(
  p_descricao text,
  p_classe_avaliacao text,
  p_servico boolean
)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    -- A: peça de engenharia da torre (código de desenho no início da descrição),
    -- classes de avaliação de materiais de engenharia e itens do procedimento.
    -- 1130/1132: materiais de engenharia da torre (eletrocalha, plataforma,
    -- placa de identificação). A 1054 (fixadores) só com código de desenho:
    -- parafuso comum de loja de construção é consumível.
    -- Material de obra que caiu na mesma classe (prego, arame recozido, vergalhão) é B.
    when p_classe_avaliacao in ('1130', '1132') and coalesce(p_descricao, '') !~* '^\s*(PREGO|ARAME\s+A[CÇ]O?\s+REC|VERGALH)' then 'A'
    when coalesce(p_descricao, '') ~ '^\s*\d{6,}[\s.-]' and not coalesce(p_servico, false) then 'A'
    when p_descricao ~* '(HEMPADUR|HEMPATHANE|HEMPEL|HEMPA|AVANTGUAR|CABLE TRAY|ELETROCALHA|DOOR FRAME|LADDER)' then 'A'
    when p_descricao ~* 'PLACA\s+(DE\s+)?IDENTIFICA' then 'A'
    when p_descricao ~* '(^|\s)FLANGE' and p_descricao !~* 'VEDA' then 'A'
    when p_descricao ~* '(^|\s)(OLHAL|EYEBOLT|EYE BOLT)' and p_descricao !~* 'GANCHO' then 'A'
    when p_descricao ~* '(^|\s)ESCADA\s+(MARINHEIRO|TORRE)' then 'A'
    when p_descricao ~* '^\s*LONA' then 'A'
    -- Chapa da torre: só com grau de aço estrutural (chapa fina de manutenção é B).
    when p_descricao ~* '^\s*CHAPA.*(S355|A572|S275)' then 'A'
    -- C: improdutivos — alimentação, ambulatório, escritório, TI, brindes,
    -- limpeza e serviços gerais.
    when p_descricao ~* 'LIMPEZA\s+(DE\s+)?(MAQ|EQUIP)' then 'B'
    when p_classe_avaliacao in ('1109', '1111', '1110', '1101', '1114', '1143', '1045') then 'C'
    when p_descricao ~* '(REFEI|MARMITEX|ALMO[CÇ]O|LANCHE|COFFEE|BUFFET|CAF[EÉ] |AGUA MINERAL|ÁGUA MINERAL|ALIMENTA|CESTA|BRINDE|VACINA|MEDICAMENT|AMBULAT|EXAME|CONSULTA M|PAPEL A4|PAPELARIA|CANETA|ESCRIT|LIMPEZA|CONSERVA[CÇ][AÃ]O|COPA |JARDINAGEM|PROPAGANDA|PUBLICIDADE|CHURRASCO|UNIFORME SOCIAL)' then 'C'
    else 'B'
  end;
$$;

create table if not exists public.sup_aval_fornecedor_classe (
  fornecedor_codigo text primary key,
  classe text not null check (classe in ('A', 'B', 'C')),
  motivo text,
  definido_por text,
  definido_por_nome text,
  definido_em timestamptz not null default now()
);

alter table public.sup_aval_fornecedor_classe enable row level security;
drop policy if exists sup_aval_fornecedor_classe_sel on public.sup_aval_fornecedor_classe;
create policy sup_aval_fornecedor_classe_sel on public.sup_aval_fornecedor_classe
  for select to authenticated using ((select public.sup_aval_pode_acessar()));
revoke all on public.sup_aval_fornecedor_classe from anon;
grant select on public.sup_aval_fornecedor_classe to authenticated;

-- Tipo de cada fornecedor no período (automático + manual)
create or replace function public.sup_aval_classes(p_inicio date, p_fim date)
returns table (
  fornecedor_codigo text,
  classe text,
  classe_auto text,
  classe_manual text,
  motivo_manual text,
  itens_a bigint,
  itens_b bigint,
  itens_c bigint,
  exemplo_a text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with itens as (
    select z.fornecedor_codigo,
           public.sup_aval_classe_item(
             z.txt_breve,
             m.classe_avaliacao,
             upper(btrim(coalesce(z.tipo_doc_compra, ''))) = 'ZP06'
               or (nullif(btrim(coalesce(z.contrato, '')), '') is not null and btrim(z.contrato) not in ('0', '—', '-'))
           ) as classe,
           btrim(z.txt_breve) as descricao
      from public.sap_zl0132_po z
      -- Catálogo SAP (tabela por trás da view materials; chave em material_code)
      left join public.sap_zl0169_162_catalogo m on m.material_code = z.material and z.material is not null
     where public.sup_aval_pode_acessar()
       and z.data_doc between p_inicio and p_fim
       and nullif(btrim(z.fornecedor_codigo), '') is not null
  ),
  auto as (
    select i.fornecedor_codigo,
           count(*) filter (where i.classe = 'A') as itens_a,
           count(*) filter (where i.classe = 'B') as itens_b,
           count(*) filter (where i.classe = 'C') as itens_c,
           min(i.descricao) filter (where i.classe = 'A') as exemplo_a
      from itens i
     group by i.fornecedor_codigo
  )
  select coalesce(a.fornecedor_codigo, c.fornecedor_codigo),
         coalesce(c.classe,
                  case when a.itens_a > 0 then 'A' when a.itens_b > 0 then 'B' when a.itens_c > 0 then 'C' end),
         case when a.itens_a > 0 then 'A' when a.itens_b > 0 then 'B' when a.itens_c > 0 then 'C' end,
         c.classe,
         c.motivo,
         coalesce(a.itens_a, 0), coalesce(a.itens_b, 0), coalesce(a.itens_c, 0),
         a.exemplo_a
    from auto a
    full join public.sup_aval_fornecedor_classe c on c.fornecedor_codigo = a.fornecedor_codigo
   where public.sup_aval_pode_acessar();
$$;

-- Comprador fixa (ou volta ao automático, com p_classe nulo)
create or replace function public.sup_aval_definir_classe(p_fornecedor_codigo text, p_classe text, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.sup_aval_pode_acessar() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if nullif(btrim(p_fornecedor_codigo), '') is null then
    raise exception 'Fornecedor sem código SAP.';
  end if;
  if p_classe is null or btrim(p_classe) = '' then
    delete from public.sup_aval_fornecedor_classe where fornecedor_codigo = btrim(p_fornecedor_codigo);
    return;
  end if;
  if upper(btrim(p_classe)) not in ('A', 'B', 'C') then
    raise exception 'Tipo inválido: %', p_classe;
  end if;
  insert into public.sup_aval_fornecedor_classe (fornecedor_codigo, classe, motivo, definido_por, definido_por_nome, definido_em)
  values (btrim(p_fornecedor_codigo), upper(btrim(p_classe)), nullif(btrim(p_motivo), ''), auth.uid()::text,
          (select name from public.core_perfis where id = auth.uid()::text), now())
  on conflict (fornecedor_codigo) do update
    set classe = excluded.classe, motivo = excluded.motivo, definido_por = excluded.definido_por,
        definido_por_nome = excluded.definido_por_nome, definido_em = now();
end;
$$;

revoke all on function public.sup_aval_classes(date, date) from public, anon;
revoke all on function public.sup_aval_definir_classe(text, text, text) from public, anon;
grant execute on function public.sup_aval_classes(date, date) to authenticated;
grant execute on function public.sup_aval_definir_classe(text, text, text) to authenticated;
grant execute on function public.sup_aval_classe_item(text, text, boolean) to authenticated;
