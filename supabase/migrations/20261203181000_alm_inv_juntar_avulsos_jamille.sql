-- Inventário Cíclico: junta os avulsos de QR da Jamille Batista em um por dia.
-- Mesma regra de 20261203180000_alm_inv_juntar_avulsos_jovens.sql (que pegou só
-- os Jovens Aprendizes); a pedido do usuário, a Jamille (Almoxarife) também.
-- Usa a tabela alm_inv_juncoes criada lá.

do $$
declare
  g record; o record; v_destino public.alm_inventarios; v_itens uuid[]; v_juntados text[]; v_ordem int;
  v_motivo constant text := 'Junção dos avulsos de QR do dia (03/12/2026)';
begin
  perform pg_advisory_xact_lock(hashtext('alm_inv_reservas'));
  for g in
    select v.criado_por_id, v.data, array_agg(v.id order by v.created_at, v.id) ids
      from public.alm_inventarios v
      join public.profiles p on p.id = v.criado_por_id::text
     where not v.excluido and v.origem = 'manual' and v.criterio = 'Leitura de QR da etiqueta'
       and p.id = 'c9bad79d-13c2-45da-a1c7-1cfc0b96de24' -- JAMILLE BATISTA (Almoxarife)
     group by v.criado_por_id, v.data
    having count(*) > 1
  loop
    select * into v_destino from public.alm_inventarios where id = g.ids[1] for update;
    v_juntados := '{}';
    for o in select v.* from public.alm_inventarios v where v.id = any(g.ids[2:]) order by v.created_at, v.id for update loop
      select coalesce(max(ordem), 0) into v_ordem from public.alm_inventario_itens where inventario_id = v_destino.id;
      with mover as (
        select i.id, row_number() over (order by i.ordem, i.created_at, i.id) n
          from public.alm_inventario_itens i
         where i.inventario_id = o.id
           and not exists (
             select 1 from public.alm_inventario_itens d
              where d.inventario_id = v_destino.id
                and regexp_replace(trim(d.material), '^0+', '') = regexp_replace(trim(i.material), '^0+', '')
                and lpad(trim(d.deposito), 4, '0') = lpad(trim(i.deposito), 4, '0'))
      ), feito as (
        update public.alm_inventario_itens i set inventario_id = v_destino.id, ordem = v_ordem + m.n
          from mover m where i.id = m.id
        returning i.id
      )
      select coalesce(array_agg(id), '{}') into v_itens from feito;

      if cardinality(v_itens) > 0 then
        insert into public.alm_inv_juncoes(inventario_origem, codigo_origem, inventario_destino, codigo_destino, itens, motivo)
        values (o.id, o.codigo, v_destino.id, v_destino.codigo, v_itens, v_motivo);
      end if;

      if not exists (select 1 from public.alm_inventario_itens where inventario_id = o.id) then
        update public.alm_inventarios
           set excluido = true, excluido_em = now(), excluido_por = format('%s: itens em %s', v_motivo, v_destino.codigo), updated_at = now()
         where id = o.id;
        v_juntados := v_juntados || o.codigo;
      else
        perform public.alm_inv_atualizar_status(o.id);
      end if;
    end loop;

    if cardinality(v_juntados) > 0 then
      update public.alm_inventarios
         set observacao = concat_ws(E'\n', nullif(observacao, ''), 'Juntados aqui: ' || array_to_string(v_juntados, ', ') || '.'),
             updated_at = now()
       where id = v_destino.id;
    end if;
    perform public.alm_inv_atualizar_status(v_destino.id);
  end loop;
end $$;
