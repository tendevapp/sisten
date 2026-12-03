-- Inventário Cíclico: a planilha importada fecha item aguardando decisão.
--
-- A pedido do almoxarifado (03/12/2026). Linha NOVA da Base Lançamento, com
-- Qtde Física, cujo material × depósito está aguardando decisão num inventário
-- do SISTEN, e com data igual ou posterior à última contagem do item: vira a
-- próxima contagem desse item (normalmente a 2ª) e encerra o item — conferido
-- se bate com o saldo, divergente se não bate. Nessa situação a linha não vira
-- item de histórico importado (seria o mesmo material contado duas vezes).
--
-- Saldo comparado: o mesmo da contagem no app (`alm_inv_registrar_contagem_auditada`):
-- foto da rodada liberada e válida se houver, senão a ZL0024 atual. Quem
-- importa pode não ter acesso de contagem, por isso a rodada é lida direto.
--
-- O vínculo linha → item fica em `alm_inv_importacao_recontagens`, para que a
-- próxima importação da mesma planilha trate a linha como já gravada (igual ou
-- alterada) e não como nova. O item continua SISTEN (sem dados_origem), então a
-- Análise de Inventário não o trata como histórico.

create table public.alm_inv_importacao_recontagens (
  origem_chave text primary key,
  item_id uuid not null references public.alm_inventario_itens(id) on delete cascade,
  contagem_id uuid references public.alm_inventario_contagens(id) on delete set null,
  data date not null,
  material text not null,
  deposito text not null,
  linha int not null,
  arquivo text not null,
  dados jsonb not null,
  criado_por uuid,
  created_at timestamptz not null default now()
);
create index alm_inv_importacao_recontagens_item on public.alm_inv_importacao_recontagens(item_id);
alter table public.alm_inv_importacao_recontagens enable row level security;
revoke all on public.alm_inv_importacao_recontagens from anon, authenticated;
grant select on public.alm_inv_importacao_recontagens to authenticated;
create policy alm_inv_importacao_recontagens_sel on public.alm_inv_importacao_recontagens for select to authenticated
using (public.has_role('admin') or public.has_page_access('almox_importar_planilhas'));

create or replace function public.alm_inv_importar_base(p_linhas jsonb, p_arquivo text, p_gravar boolean default false)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp
set statement_timeout = '180s'
as $$
declare
  v_resumo jsonb;
  v_inv uuid;
  v_item uuid;
  v_data date;
  v_lote text := 'base-lancamento-' || gen_random_uuid()::text;
  v_nome text;
  v_r record;
  v_f record;
  v_qtd numeric;
  v_saldo numeric;
  v_prep uuid;
  v_div boolean;
  v_contagem uuid;
  v_fechados jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('alm_inv_reservas'));
  if not (auth.uid() is null and session_user in ('postgres','supabase_admin')) and not exists (
    select 1 from public.profiles where id = auth.uid()::text and status = 'ativo'
      and ('admin' = any(roles) or page_access->>'almox_importar_planilhas' = 'true')
  ) then raise exception 'Sem permissão para importar inventário.'; end if;
  if jsonb_typeof(p_linhas) is distinct from 'array' or jsonb_array_length(p_linhas) not between 1 and 20000 then
    raise exception 'A importação deve conter de 1 a 20.000 registros.';
  end if;
  if nullif(trim(p_arquivo), '') is null then raise exception 'Informe o arquivo de origem.'; end if;
  select name into v_nome from public.profiles where id = auth.uid()::text;
  v_nome := coalesce(v_nome, 'MIGRAÇÃO HISTÓRICA');
  -- Serializa importações, incluindo a análise final imediatamente antes de gravar.
  perform pg_advisory_xact_lock(hashtext('alm_inv_importar_base'));
  drop table if exists pg_temp.alm_inv_entrada;
  create temp table alm_inv_entrada on commit drop as
    select x.*, concat(x.data, '|', x.material, '|', x.deposito, '|',
      row_number() over(partition by x.data,x.material,x.deposito order by x.linha)) chave
    from jsonb_to_recordset(p_linhas) as x(linha int,data date,material text,deposito text,dados jsonb);
  if exists (select 1 from pg_temp.alm_inv_entrada where linha < 4 or data is null
      or nullif(trim(material),'') is null or deposito !~ '^[0-9]{4}$' or deposito is null
      or jsonb_typeof(dados) is distinct from 'object'
      or dados->>'Status' is null or dados->>'Status' not in ('OK','Divergência')
      or (dados->>'Qtde Física')::numeric < 0
      or dados->>'Material' is distinct from material or (dados->>'Data')::date is distinct from data)
    or (select count(*) <> count(distinct linha) from pg_temp.alm_inv_entrada) then
    raise exception 'Registros inválidos na Base Lançamento.';
  end if;
  create unique index on alm_inv_entrada(chave);

  -- O que já foi gravado de importações anteriores: itens de histórico e
  -- linhas que fecharam item aguardando decisão.
  drop table if exists pg_temp.alm_inv_existentes;
  create temp table alm_inv_existentes on commit drop as
    select i.origem_chave chave, i.dados_origem dados, v.data, i.material, i.deposito, v.excluido
      from public.alm_inventario_itens i join public.alm_inventarios v on v.id=i.inventario_id
     where i.origem_chave is not null
    union all
    select r.origem_chave, r.dados, r.data, r.material, r.deposito, false
      from public.alm_inv_importacao_recontagens r;
  create index on alm_inv_existentes(chave);

  -- Linha nova que fecha item aguardando decisão: mesmo material × depósito,
  -- data >= dia da última contagem (horário de Brasília). Mais de uma linha
  -- para o mesmo item: vale a mais recente. Uma linha fecha um item só.
  drop table if exists pg_temp.alm_inv_fecha;
  create temp table alm_inv_fecha on commit drop as
    select distinct on (c.chave) c.*
      from (
        select distinct on (i.id)
               i.id item_id, i.inventario_id, v.codigo inventario, i.material item_material, i.deposito item_deposito,
               u.numero + 1 numero, e.chave, e.linha, e.data, e.material, e.deposito, e.dados,
               (e.dados->>'Qtde Física')::numeric qtd
          from public.alm_inventario_itens i
          join public.alm_inventarios v on v.id=i.inventario_id and not v.excluido
          join lateral (select c.numero, c.created_at from public.alm_inventario_contagens c
                         where c.item_id=i.id order by c.numero desc limit 1) u on true
          join pg_temp.alm_inv_entrada e
            on ltrim(btrim(e.material),'0') = ltrim(btrim(i.material),'0')
           and e.deposito = lpad(btrim(i.deposito),4,'0')
         where i.status='aguardando_decisao' and i.origem_chave is null and u.numero < 3
           and e.dados->>'Qtde Física' is not null
           and e.data >= (u.created_at at time zone 'America/Sao_Paulo')::date
           and not exists(select 1 from pg_temp.alm_inv_existentes x where x.chave=e.chave)
         order by i.id, e.data desc, e.linha desc
      ) c
     order by c.chave, c.item_id;

  select jsonb_build_object(
    'total', (select count(*) from pg_temp.alm_inv_entrada),
    'novos', count(*) filter (where x.chave is null),
    'iguais', count(*) filter (where x.chave is not null and public.alm_inv_normalizar_origem(x.dados) = public.alm_inv_normalizar_origem(e.dados)),
    'alterados', count(*) filter (where x.chave is not null and public.alm_inv_normalizar_origem(x.dados) <> public.alm_inv_normalizar_origem(e.dados)),
    'ausentes', 0, 'inseridos', 0,
    'fecham_divergencia', (select count(*) from pg_temp.alm_inv_fecha)
  ) into v_resumo
  from pg_temp.alm_inv_entrada e left join pg_temp.alm_inv_existentes x on x.chave=e.chave;

  v_resumo := v_resumo || jsonb_build_object('ausentes', (
    select count(*) from pg_temp.alm_inv_existentes x
    where not x.excluido and not exists(select 1 from pg_temp.alm_inv_entrada e where e.chave=x.chave)
  ), 'diferencas', coalesce((
    select jsonb_agg(d order by d->>'data',d->>'chave') from (
      select jsonb_build_object('chave', e.chave,'linha',e.linha,'data',e.data,'material',e.material,'deposito',e.deposito,'tipo','alterado',
        'campos',(select jsonb_agg(jsonb_build_object('campo',k,'anterior',x.dados->k,'planilha',e.dados->k) order by k)
          from jsonb_object_keys(e.dados || x.dados) k
          where public.alm_inv_normalizar_origem(e.dados)->k is distinct from public.alm_inv_normalizar_origem(x.dados)->k)) d
      from pg_temp.alm_inv_entrada e join pg_temp.alm_inv_existentes x on x.chave=e.chave
      where public.alm_inv_normalizar_origem(x.dados) <> public.alm_inv_normalizar_origem(e.dados)
      union all
      select jsonb_build_object('chave',x.chave,'linha',null,'data',x.data,'material',x.material,'deposito',x.deposito,'tipo','ausente','campos','[]'::jsonb)
      from pg_temp.alm_inv_existentes x
      where not x.excluido and not exists(select 1 from pg_temp.alm_inv_entrada e where e.chave=x.chave)
    ) dif
  ), '[]'::jsonb), 'recontagens', coalesce((
    select jsonb_agg(jsonb_build_object('linha',f.linha,'data',f.data,'material',f.material,'deposito',f.deposito,
             'inventario',f.inventario,'numero',f.numero,'quantidade',f.qtd) order by f.linha)
      from pg_temp.alm_inv_fecha f
  ), '[]'::jsonb));
  if not p_gravar then return v_resumo; end if;

  -- 1) Linhas que fecham item aguardando decisão.
  for v_f in select * from pg_temp.alm_inv_fecha order by linha loop
    -- Rodada mais recente do inventário, liberada, da ZL0024 atual e dentro da
    -- janela: vale a foto (como alm_inv_contexto_auditoria, sem as pendências).
    v_prep := null; v_saldo := null;
    select s.saldo, s.preparacao_id into v_saldo, v_prep
      from (select p.* from public.alm_inv_preparacoes p where p.inventario_id=v_f.inventario_id
             order by p.solicitado_em desc, p.id desc limit 1) p
      join public.dataset_versions b on b.dataset='estoque'
      join public.alm_inv_preparo_saldos s on s.preparacao_id=p.id and s.item_id=v_f.item_id
     where p.liberado_em is not null and p.versao_zl0024=b.version and clock_timestamp()<=p.valida_ate;
    if v_prep is null then
      v_saldo := public.alm_inv_saldo_zl0024(v_f.item_material, v_f.item_deposito);
    end if;
    v_div := round(v_f.qtd,3) <> round(coalesce(v_saldo,0),3);

    insert into public.alm_inventario_contagens(item_id,numero,quantidade,divergente,saldo_ref,endereco_encontrado,validade,observacao,
      contado_por_id,contado_por_nome,preparacao_id,iniciada_em,duracao_segundos)
    values(v_f.item_id,v_f.numero,v_f.qtd,v_div,coalesce(v_saldo,0),nullif(upper(trim(v_f.dados->>'Endereço Encontrado')),''),
      case when v_f.dados->>'Data Validade' ~ '^\d{4}-\d{2}-\d{2}$' then (v_f.dados->>'Data Validade')::date end,
      format('Recontagem importada da planilha %s (linha %s, %s).', p_arquivo, v_f.linha, to_char(v_f.data,'DD/MM/YYYY')),
      auth.uid(),v_nome,v_prep,clock_timestamp(),0)
    returning id into v_contagem;

    update public.alm_inventario_itens set
      status = case when v_div then 'divergente' else 'conferido' end,
      saldo_sistema = coalesce(v_saldo,0), qtd_final = v_f.qtd, diferenca = v_f.qtd - coalesce(v_saldo,0),
      encerrado_em = clock_timestamp(), encerrado_por = v_nome,
      alerta = case when v_div then format('Divergente na %sª contagem, importada da planilha (linha %s): contado %s, saldo %s (diferença %s).',
                      v_f.numero, v_f.linha, v_f.qtd, coalesce(v_saldo,0), v_f.qtd - coalesce(v_saldo,0)) end
    where id = v_f.item_id;
    perform public.alm_inv_atualizar_status(v_f.inventario_id);

    insert into public.alm_inv_importacao_recontagens(origem_chave,item_id,contagem_id,data,material,deposito,linha,arquivo,dados,criado_por)
    values(v_f.chave,v_f.item_id,v_contagem,v_f.data,v_f.material,v_f.deposito,v_f.linha,p_arquivo,v_f.dados,auth.uid());

    v_fechados := v_fechados || jsonb_build_object('linha',v_f.linha,'data',v_f.data,'material',v_f.material,'deposito',v_f.deposito,
      'inventario',v_f.inventario,'numero',v_f.numero,'quantidade',v_f.qtd,'resultado',case when v_div then 'divergente' else 'conferido' end);
  end loop;

  -- 2) Demais linhas novas: histórico importado, como antes.
  for v_data in select distinct e.data from pg_temp.alm_inv_entrada e
    where not exists(select 1 from pg_temp.alm_inv_existentes x where x.chave=e.chave)
      and not exists(select 1 from pg_temp.alm_inv_fecha f where f.chave=e.chave) order by e.data loop
    -- Índice reinicia por dia, usando o gerador único já utilizado pelo módulo.
    insert into public.alm_inventarios(codigo,data,criterio,observacao,status,concluido_em,criado_por_id,criado_por_nome,origem,lote_importacao)
    values(public.alm_receb_proximo_codigo('INV',v_data,'alm_inventarios'),v_data,'Histórico importado',
      'Base Lançamento: ' || p_arquivo,'concluido',v_data + time '12:00',auth.uid(),v_nome,'importacao_historica',v_lote)
    returning id into v_inv;
    for v_r in select e.* from pg_temp.alm_inv_entrada e where e.data=v_data
      and not exists(select 1 from pg_temp.alm_inv_existentes x where x.chave=e.chave)
      and not exists(select 1 from pg_temp.alm_inv_fecha f where f.chave=e.chave) order by e.linha loop
      v_qtd := (v_r.dados->>'Qtde Física')::numeric;
      v_saldo := (v_r.dados->>'Stock UL (Dep)')::numeric;
      insert into public.alm_inventario_itens(inventario_id,ordem,material,descricao,deposito,status,saldo_sistema,qtd_final,diferenca,
        alerta,encerrado_em,encerrado_por,origem_linha,dados_origem,origem_chave)
      values(v_inv,v_r.linha-3,v_r.material,v_r.dados->>'Descrição',v_r.deposito,
        case when v_r.dados->>'Status'='OK' then 'conferido' else 'divergente' end,v_saldo,v_qtd,(v_r.dados->>'Diferença')::numeric,
        case when v_r.deposito='0000' then 'Depósito ausente na fonte.' when v_qtd is null then 'Quantidade física ausente na fonte.' end,
        v_data + time '12:00',v_nome,v_r.linha,v_r.dados,v_r.chave) returning id into v_item;
      -- A fonte contém só o resultado final, não as quantidades de cada recontagem.
      -- Nº Contagem (inclusive 4/5) fica integral em dados_origem para a análise.
      if v_qtd is not null then
        insert into public.alm_inventario_contagens(item_id,numero,quantidade,divergente,saldo_ref,endereco_encontrado,validade,observacao,contado_por_nome,created_at)
        values(v_item,1,v_qtd,v_r.dados->>'Status'<>'OK',coalesce(v_saldo,0),v_r.dados->>'Endereço Encontrado',
          case when v_r.dados->>'Data Validade' ~ '^\d{4}-\d{2}-\d{2}$' then (v_r.dados->>'Data Validade')::date end,
          'Resultado final da planilha; recontagens e validade original preservadas em dados_origem.',v_nome,v_data + time '12:00');
      end if;
    end loop;
  end loop;
  v_resumo := v_resumo || jsonb_build_object('inseridos',v_resumo->'novos','recontagens',v_fechados);
  insert into public.alm_inv_importacoes(arquivo,criado_por,resumo) values(p_arquivo,auth.uid(),v_resumo);
  return v_resumo;
end;
$$;
revoke all on function public.alm_inv_importar_base(jsonb,text,boolean) from public, anon;
grant execute on function public.alm_inv_importar_base(jsonb,text,boolean) to authenticated;
