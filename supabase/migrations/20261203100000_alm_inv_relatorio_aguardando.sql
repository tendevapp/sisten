-- Inventário Cíclico: relatório (PDF) dos itens aguardando decisão.
--
-- A gestão do almoxarifado quer, antes de decidir recontar ou encerrar, a
-- lista com a quantidade contada, o saldo esperado no momento da contagem
-- (`saldo_ref`) e o saldo da ZL0024 de hoje.
--
-- `saldo_ref` não tem grant de leitura (contagem cega) e só vira
-- `saldo_sistema` quando o item encerra. Esta função revela o esperado APENAS
-- de item em `aguardando_decisao` e APENAS para quem libera o inventário
-- (`alm_inv_pode_liberar`: admin ou acesso de importar planilhas do almox) —
-- quem conta não pode ver o número antes da recontagem.
--
-- Saldo de hoje: `alm_inv_saldo_zl0024`, a mesma regra da contagem sem rodada
-- (soma do material nos depósitos que contam).

create or replace function public.alm_inv_relatorio_aguardando(p_itens uuid[])
returns table (
  item_id uuid,
  contagem_numero int,
  quantidade_contada numeric,
  saldo_esperado numeric,
  contado_em timestamptz,
  contado_por_nome text,
  endereco_encontrado text,
  saldo_hoje numeric,
  zl0024_importada_em timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.alm_inv_pode_liberar() then
    raise exception 'Sem acesso: o saldo esperado só aparece para a gestão do inventário.';
  end if;
  return query
    select i.id,
           c.numero,
           c.quantidade,
           c.saldo_ref,
           c.created_at,
           c.contado_por_nome,
           c.endereco_encontrado,
           public.alm_inv_saldo_zl0024(i.material, i.deposito),
           (select d.updated_at from public.dataset_versions d where d.dataset = 'estoque')
      from public.alm_inventario_itens i
      join lateral (
        select x.numero, x.quantidade, x.saldo_ref, x.created_at, x.contado_por_nome, x.endereco_encontrado
          from public.alm_inventario_contagens x
         where x.item_id = i.id
         order by x.numero desc
         limit 1
      ) c on true
     where i.id = any(p_itens)
       and i.status = 'aguardando_decisao';
end;
$$;

revoke all on function public.alm_inv_relatorio_aguardando(uuid[]) from public, anon;
grant execute on function public.alm_inv_relatorio_aguardando(uuid[]) to authenticated;
