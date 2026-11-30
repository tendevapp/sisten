-- Controle de Estoque › Autonomia — quanto o estoque dura, onde o consumo
-- acelera e, para material ligado à produção, quanto falta para os tramos que
-- ainda vão passar pela etapa.
--
-- 1) private.mv_almox_consumo_semanal — consumo REAL por material e semana ISO.
--    Consumo = saída líquida dos depósitos de reposição (os mesmos do
--    saldo_reposicao do Controle). Transferência entre dois depósitos de
--    reposição soma zero (as duas pernas estão dentro); transferência para um
--    depósito fora da reposição conta como saída. Entradas (101/131/501…) e
--    inventário (701/702) ficam de fora.
--    Por que não a regra da faixa ("perna negativa do 311"): o arame de
--    metalização vai 0300 → 0001 → 0105 e só depois sai por 261; a perna
--    negativa contava o mesmo quilo duas vezes (4.299 kg contra 1.050 kg
--    baixados de verdade de jul a out/2026).
-- 2) almox_consumo_vinculo — material ligado a um marco do apontamento por
--    tramo (ex.: arame → "liberado para Jato"); consumo por tramo calculado
--    pela tela ou digitado.
-- 3) almox_ritmo_tramos() — escopo, tramos que já passaram e ritmo semanal por
--    marco. Security definer: quem vê o Controle de Estoque não precisa de
--    acesso às tabelas da Produção; devolve só contagens.

set statement_timeout = '300s';

-- 1) Série semanal ----------------------------------------------------------

create materialized view if not exists private.mv_almox_consumo_semanal as
with semanal as (
  select m.material,
         m.centro,
         date_trunc('week', m.data_lancamento)::date as semana,
         -sum(m.qtd_um_registro) as consumo
    from public.sap_mb51_mov m
   where m.material is not null
     and m.data_lancamento is not null
     and m.tipo_movimento in (
       '201','202','221','222','241','242','261','262','281','282','291','292',
       '551','552','601','602',
       '301','302','309','310','311','312','313','314','315','316')
     and coalesce(m.deposito, '') <> all (array[
       '0030','0070','0080','0100','0110','0120','0126','0201','0202','0203','0210'])
   group by 1, 2, 3
)
select material,
       centro,
       jsonb_agg(jsonb_build_array(semana, round(consumo, 3)) order by semana) as serie,
       max(semana) as ultima_semana,
       now() as calculado_em
  from semanal
 where consumo <> 0
 group by material, centro;

create unique index if not exists mv_almox_consumo_semanal_chave_uidx
  on private.mv_almox_consumo_semanal (material, centro);
revoke all on private.mv_almox_consumo_semanal from anon;
grant select on private.mv_almox_consumo_semanal to authenticated;

create or replace view public.vw_almox_consumo_semanal with (security_invoker = true) as
select c.material, c.centro, c.serie, c.ultima_semana, c.calculado_em
  from private.mv_almox_consumo_semanal c
 where public.has_role('admin')
    or public.has_page_access('almox_controle_estoque')
    or public.has_page_access('almox_controle_estoque_editar');
revoke all on public.vw_almox_consumo_semanal from anon;
grant select on public.vw_almox_consumo_semanal to authenticated;

-- O recálculo do Controle passa a refazer a série junto.
create or replace function public.refresh_almox_controle_estoque()
returns timestamptz
language plpgsql
security definer
set search_path = public, private, pg_temp
set statement_timeout = '300s'
as $$
begin
  if not pg_try_advisory_xact_lock(hashtext('refresh_almox_controle_estoque')) then
    return null;
  end if;
  refresh materialized view concurrently private.mv_estoque_reposicao;
  refresh materialized view concurrently private.mv_almox_controle_estoque;
  refresh materialized view concurrently private.mv_almox_consumo_semanal;
  return now();
end;
$$;
revoke all on function public.refresh_almox_controle_estoque() from public, anon;
grant execute on function public.refresh_almox_controle_estoque() to authenticated;

-- 2) Vínculo material × marco de produção ------------------------------------

create table if not exists public.almox_consumo_vinculo (
  id uuid primary key default gen_random_uuid(),
  material text not null,
  marco text not null check (marco in ('inicio','liberado_nav02','liberado_jato','liberado_patio','expedido')),
  -- Nulo = a tela calcula pelo histórico (consumo ÷ tramos no mesmo período).
  consumo_por_tramo numeric check (consumo_por_tramo is null or consumo_por_tramo > 0),
  observacao text,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create unique index if not exists almox_consumo_vinculo_material_uidx
  on public.almox_consumo_vinculo (material) where ativo;

alter table public.almox_consumo_vinculo enable row level security;

create policy almox_consumo_vinculo_select on public.almox_consumo_vinculo
  for select to authenticated
  using (public.has_role('admin')
         or public.has_page_access('almox_controle_estoque')
         or public.has_page_access('almox_controle_estoque_editar'));

create policy almox_consumo_vinculo_insert on public.almox_consumo_vinculo
  for insert to authenticated
  with check (public.has_role('admin') or public.has_page_access('almox_controle_estoque_editar'));

create policy almox_consumo_vinculo_update on public.almox_consumo_vinculo
  for update to authenticated
  using (public.has_role('admin') or public.has_page_access('almox_controle_estoque_editar'))
  with check (public.has_role('admin') or public.has_page_access('almox_controle_estoque_editar'));

revoke all on public.almox_consumo_vinculo from anon;
grant select, insert, update on public.almox_consumo_vinculo to authenticated;

create or replace function private.almox_consumo_vinculo_carimbo()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists almox_consumo_vinculo_carimbo on public.almox_consumo_vinculo;
create trigger almox_consumo_vinculo_carimbo
  before update on public.almox_consumo_vinculo
  for each row execute function private.almox_consumo_vinculo_carimbo();

-- Arame de metalização: aplicado logo depois do jateamento.
insert into public.almox_consumo_vinculo (material, marco, observacao, created_by, updated_by)
select v.material, 'liberado_jato', 'Arame de metalização — consumido na metalização, depois do jato.', null, null
  from (values ('1433185'), ('1433206')) as v(material)
 where not exists (select 1 from public.almox_consumo_vinculo x where x.material = v.material and x.ativo);

-- 3) Ritmo de tramos por marco ------------------------------------------------

create or replace function public.almox_ritmo_tramos()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  resultado jsonb;
begin
  if not (public.has_role('admin')
          or public.has_page_access('almox_controle_estoque')
          or public.has_page_access('almox_controle_estoque_editar')) then
    raise exception 'Sem acesso ao Controle de Estoque.' using errcode = '42501';
  end if;

  with universo as (
    select coalesce(e.id, a.tramo_id) as tramo_id,
           coalesce(e.tramo, a.tramo) as tipo,
           e.etapa_categoria,
           a.inicio_em, a.liberado_nav02_em, a.liberado_jato_em, a.liberado_patio_em, a.expedido_em
      from public.prod_tramos_entrega e
      full join public.prod_apt_tramos_atual a on a.tramo_id = e.id
  ),
  marcos(marco, ordem) as (
    values ('inicio', 0), ('liberado_nav02', 1), ('liberado_jato', 2), ('liberado_patio', 3), ('expedido', 4)
  ),
  por_tramo as (
    select m.marco,
           u.tipo,
           -- Data em que o tramo passou pelo marco (nula quando só se sabe que passou).
           case m.ordem
             when 0 then u.inicio_em when 1 then u.liberado_nav02_em when 2 then u.liberado_jato_em
             when 3 then u.liberado_patio_em else u.expedido_em end as data_marco,
           (  (m.ordem <= 0 and u.inicio_em is not null)
           or (m.ordem <= 1 and u.liberado_nav02_em is not null)
           or (m.ordem <= 2 and u.liberado_jato_em is not null)
           or (m.ordem <= 3 and u.liberado_patio_em is not null)
           or u.expedido_em is not null
           or u.etapa_categoria = 'expedido'
           or (m.ordem <= 3 and u.etapa_categoria = 'patio')) as passou
      from universo u cross join marcos m
  ),
  resumo as (
    select marco,
           count(*) as escopo,
           count(*) filter (where passou) as passados,
           count(*) filter (where not passou) as restantes,
           (select coalesce(jsonb_object_agg(t.tipo, t.n), '{}'::jsonb)
              from (select p2.tipo, count(*) as n from por_tramo p2
                     where p2.marco = p.marco and not p2.passou and p2.tipo is not null
                     group by p2.tipo) t) as restantes_por_tipo,
           (select coalesce(jsonb_agg(jsonb_build_array(s.semana, s.n) order by s.semana), '[]'::jsonb)
              from (select date_trunc('week', p3.data_marco)::date as semana, count(*) as n
                      from por_tramo p3
                     where p3.marco = p.marco and p3.data_marco is not null
                     group by 1) s) as semanas
      from por_tramo p
     group by marco
  )
  select jsonb_build_object(
           'gerado_em', now(),
           'marcos', coalesce(jsonb_object_agg(marco, jsonb_build_object(
             'escopo', escopo, 'passados', passados, 'restantes', restantes,
             'restantes_por_tipo', restantes_por_tipo, 'semanas', semanas)), '{}'::jsonb))
    into resultado
    from resumo;

  return resultado;
end;
$$;
revoke all on function public.almox_ritmo_tramos() from public, anon;
grant execute on function public.almox_ritmo_tramos() to authenticated;
