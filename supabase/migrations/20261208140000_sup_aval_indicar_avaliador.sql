-- Ava. Fornecedor: "Indicar avaliador".
--
-- O comprador marca com @ quem conhece o fornecedor (ex.: a área que recebeu o
-- serviço) para responder o FRM.SUP-0005/0003. O indicado vê o pedido em
-- Geral › Pendências › Ava. Fornecedor: a lista do que foi comprado (só
-- descrição, RM e PO, sem valores) e o questionário.
--
-- O indicado nem sempre é comprador, então não passa pela RLS do módulo:
--  - lê e responde só pelas RPCs abaixo, que conferem a indicação;
--  - a contagem de indicações pendentes fica no próprio perfil
--    (core_perfis.sup_aval_indicacoes_pendentes) e libera a página de
--    Pendências e a aba sem depender de liberação manual do admin.

alter table public.core_perfis
  add column if not exists sup_aval_indicacoes_pendentes integer not null default 0;

create table if not exists public.sup_aval_indicacoes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('MATERIAIS', 'SERVICOS')),
  fornecedor_codigo text,
  fornecedor_nome text not null,
  fornecedor_cnpj text,
  periodo_meses smallint not null default 12 check (periodo_meses between 1 and 36),
  avaliador_id text not null references public.core_perfis(id) on delete cascade,
  avaliador_nome text,
  mensagem text,
  status text not null default 'pendente' check (status in ('pendente', 'respondida', 'cancelada')),
  frm_id uuid references public.sup_aval_frm(id) on delete set null,
  indicado_por text,
  indicado_por_nome text,
  created_at timestamptz not null default now(),
  respondida_em timestamptz,
  cancelada_em timestamptz,
  cancelada_por text
);

create index if not exists sup_aval_indicacoes_avaliador_idx on public.sup_aval_indicacoes (avaliador_id, status);
create index if not exists sup_aval_indicacoes_fornecedor_idx on public.sup_aval_indicacoes (fornecedor_codigo, created_at desc);
-- Um pedido aberto por avaliador, fornecedor e formulário.
create unique index if not exists sup_aval_indicacoes_pendente_uk
  on public.sup_aval_indicacoes (avaliador_id, coalesce(fornecedor_codigo, upper(fornecedor_nome)), tipo)
  where status = 'pendente';

alter table public.sup_aval_indicacoes enable row level security;

drop policy if exists sup_aval_indicacoes_sel on public.sup_aval_indicacoes;
create policy sup_aval_indicacoes_sel on public.sup_aval_indicacoes
  for select to authenticated
  using ((select public.sup_aval_pode_acessar()) or avaliador_id = (select auth.uid())::text);

revoke all on public.sup_aval_indicacoes from anon;
grant select on public.sup_aval_indicacoes to authenticated;

-- Contagem de pendentes no perfil do avaliador
create or replace function public.sup_aval_indicacoes_recontar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids text[];
begin
  v_ids := array_remove(array[
    case when tg_op in ('UPDATE', 'DELETE') then old.avaliador_id end,
    case when tg_op in ('INSERT', 'UPDATE') then new.avaliador_id end
  ], null);
  -- core_perfis_proteger_autorizacao só deixa passar esta coluna com a marca ligada.
  perform set_config('sisten.sup_aval_recontar', 'on', true);
  update public.core_perfis p
     set sup_aval_indicacoes_pendentes = (
       select count(*) from public.sup_aval_indicacoes i
        where i.avaliador_id = p.id and i.status = 'pendente')
   where p.id = any(v_ids);
  perform set_config('sisten.sup_aval_recontar', 'off', true);
  return null;
end;
$$;

-- A proteção do perfil barra o usuário de mexer em campos de autorização; a
-- contagem só muda pela recontagem acima (marca local da transação).
create or replace function public.core_perfis_proteger_autorizacao()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  -- Colunas que o próprio usuário pode alterar no seu perfil.
  v_liberadas text[] := array[
    'name',
    'cargo',
    'notification_preferences',
    'tours_seen',
    'must_change_password'
  ];
begin
  if auth.uid() is null then
    return new;
  end if;

  if public.has_role('admin') then
    return new;
  end if;

  -- Contagem de pedidos de avaliação de fornecedor (trigger da sup_aval_indicacoes).
  if coalesce(current_setting('sisten.sup_aval_recontar', true), '') = 'on' then
    v_liberadas := v_liberadas || 'sup_aval_indicacoes_pendentes'::text;
  end if;

  if (to_jsonb(new) - v_liberadas) is distinct from (to_jsonb(old) - v_liberadas) then
    raise exception 'Sem permissão para alterar campos de autorização do perfil.'
      using errcode = '42501';
  end if;

  -- O usuário pode limpar a exigência de troca de senha (primeiro login),
  -- mas não pode ligá-la — isso é do admin (reset de senha).
  if coalesce(new.must_change_password, false) and not coalesce(old.must_change_password, false) then
    raise exception 'Sem permissão para exigir troca de senha.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_sup_aval_indicacoes_recontar on public.sup_aval_indicacoes;
create trigger trg_sup_aval_indicacoes_recontar
  after insert or update of status, avaliador_id or delete on public.sup_aval_indicacoes
  for each row execute function public.sup_aval_indicacoes_recontar();

-- ---------------------------------------------------------------------------
-- Comprador indica um ou mais avaliadores
-- ---------------------------------------------------------------------------
create or replace function public.sup_aval_indicar_avaliador(
  p_fornecedor_codigo text,
  p_fornecedor_nome text,
  p_fornecedor_cnpj text,
  p_tipo text,
  p_periodo_meses integer,
  p_avaliadores text[],
  p_mensagem text default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text := auth.uid()::text;
  v_nome_quem text;
  v_tipo text := upper(btrim(coalesce(p_tipo, '')));
  v_form text;
  v_av record;
  v_id uuid;
  v_n integer := 0;
begin
  if not public.sup_aval_pode_acessar() then
    raise exception 'Sem permissão para indicar avaliador.' using errcode = '42501';
  end if;
  if v_tipo not in ('MATERIAIS', 'SERVICOS') then
    raise exception 'Formulário inválido: %', p_tipo;
  end if;
  if nullif(btrim(p_fornecedor_nome), '') is null then
    raise exception 'Fornecedor sem nome.';
  end if;
  if coalesce(array_length(p_avaliadores, 1), 0) = 0 then
    raise exception 'Escolha ao menos um avaliador.';
  end if;

  v_form := case v_tipo when 'SERVICOS' then 'FRM.SUP-0003' else 'FRM.SUP-0005' end;
  select name into v_nome_quem from public.core_perfis where id = v_uid;

  for v_av in
    select p.id, p.name
      from public.core_perfis p
     where p.id = any(p_avaliadores)
       and coalesce(p.status, 'ativo') = 'ativo'
  loop
    -- Já tem pedido aberto para o mesmo fornecedor/formulário: só atualiza o recado.
    update public.sup_aval_indicacoes
       set mensagem = coalesce(nullif(btrim(p_mensagem), ''), mensagem),
           periodo_meses = greatest(1, least(36, coalesce(p_periodo_meses, periodo_meses)))
     where avaliador_id = v_av.id
       and status = 'pendente'
       and tipo = v_tipo
       and coalesce(fornecedor_codigo, upper(fornecedor_nome))
           = coalesce(nullif(btrim(p_fornecedor_codigo), ''), upper(btrim(p_fornecedor_nome)))
    returning id into v_id;

    if v_id is null then
      insert into public.sup_aval_indicacoes (
        tipo, fornecedor_codigo, fornecedor_nome, fornecedor_cnpj, periodo_meses,
        avaliador_id, avaliador_nome, mensagem, indicado_por, indicado_por_nome)
      values (
        v_tipo, nullif(btrim(p_fornecedor_codigo), ''), btrim(p_fornecedor_nome), nullif(btrim(p_fornecedor_cnpj), ''),
        greatest(1, least(36, coalesce(p_periodo_meses, 12))),
        v_av.id, v_av.name, nullif(btrim(p_mensagem), ''), v_uid, v_nome_quem)
      returning id into v_id;

      insert into public.core_notificacoes (id, user_id, title, description, type, is_read, created_at, context_key)
      values (
        'n_' || replace(gen_random_uuid()::text, '-', ''), v_av.id,
        'Avaliação de fornecedor: você foi indicado',
        format('%s pediu sua avaliação de %s (%s). Responda em Pendências › Ava. Fornecedor.',
               coalesce(split_part(v_nome_quem, ' ', 1), 'Suprimentos'), btrim(p_fornecedor_nome), v_form),
        'info', false, now(), '/pendencias?aba=avaliacao-fornecedor');
      v_n := v_n + 1;
    end if;
    v_id := null;
  end loop;

  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Comprador cancela o pedido
-- ---------------------------------------------------------------------------
create or replace function public.sup_aval_cancelar_indicacao(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.sup_aval_pode_acessar() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  update public.sup_aval_indicacoes
     set status = 'cancelada', cancelada_em = now(), cancelada_por = auth.uid()::text
   where id = p_id and status = 'pendente';
end;
$$;

-- ---------------------------------------------------------------------------
-- O que foi comprado do fornecedor (sem valores) — para o avaliador
-- ---------------------------------------------------------------------------
create or replace function public.sup_aval_indicacao_itens(p_indicacao_id uuid)
returns table (
  nro_pedido text,
  rm text,
  data_pedido date,
  material text,
  descricao text,
  qtd numeric,
  unidade text,
  requisitante text,
  servico boolean,
  data_migo date
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_ind public.sup_aval_indicacoes;
begin
  select * into v_ind from public.sup_aval_indicacoes i where i.id = p_indicacao_id;
  if v_ind.id is null then return; end if;
  if v_ind.avaliador_id <> auth.uid()::text and not public.sup_aval_pode_acessar() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if v_ind.fornecedor_codigo is null then return; end if;

  return query
  with base as (
    select z.doc_compra, nullif(btrim(z.reqc), '') as rm, z.data_doc, nullif(btrim(z.material), '') as material,
           btrim(z.txt_breve) as descricao, z.qtd_pedido::numeric as qtd,
           nullif(btrim(z.unidade_medida_pedido), '') as unidade, nullif(btrim(z.requisitante), '') as requisitante,
           (upper(btrim(coalesce(z.tipo_doc_compra, ''))) = 'ZP06'
             or (nullif(btrim(coalesce(z.contrato, '')), '') is not null
                 and btrim(z.contrato) not in ('0', '—', '-'))) as servico,
           z.data_migo, z.item
      from public.sap_zl0132_po z
     where z.fornecedor_codigo = v_ind.fornecedor_codigo
       and z.data_doc >= (v_ind.created_at::date - make_interval(months => v_ind.periodo_meses))::date
       and nullif(btrim(z.doc_compra), '') is not null
  ),
  do_tipo as (
    select * from base b where b.servico = (v_ind.tipo = 'SERVICOS')
  ),
  escolhido as (
    -- Fornecedor só com o outro tipo no período: mostra tudo em vez de lista vazia.
    select * from do_tipo
    union all
    select * from base where not exists (select 1 from do_tipo)
  )
  select e.doc_compra, e.rm, e.data_doc, e.material, e.descricao, e.qtd, e.unidade, e.requisitante, e.servico, e.data_migo
    from escolhido e
   order by e.data_doc desc nulls last, e.doc_compra desc, lpad(coalesce(e.item, ''), 6, '0')
   limit 300;
end;
$$;

-- ---------------------------------------------------------------------------
-- Avaliador responde: grava o FRM e fecha o pedido. Idempotente — o reenvio
-- da fila offline devolve o FRM já gravado.
-- ---------------------------------------------------------------------------
create or replace function public.sup_aval_responder_indicacao(p_indicacao_id uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text := auth.uid()::text;
  v_ind public.sup_aval_indicacoes;
  v_frm public.sup_aval_frm;
  v_form text;
begin
  select * into v_ind from public.sup_aval_indicacoes where id = p_indicacao_id for update;
  if v_ind.id is null then
    raise exception 'Pedido de avaliação não encontrado.';
  end if;
  if v_ind.avaliador_id <> v_uid and not public.has_role('admin') then
    raise exception 'Este pedido de avaliação é de outra pessoa.' using errcode = '42501';
  end if;
  if v_ind.status = 'respondida' then
    select * into v_frm from public.sup_aval_frm where id = v_ind.frm_id;
    return jsonb_build_object('frm_id', v_ind.frm_id, 'codigo', v_frm.codigo);
  end if;
  if v_ind.status = 'cancelada' then
    raise exception 'Suprimentos cancelou este pedido de avaliação.';
  end if;

  insert into public.sup_aval_frm (
    data_avaliacao, periodo_meses, tipo, fornecedor_codigo, fornecedor_nome, fornecedor_cnpj,
    respostas, justificativas, notas_criterio, nota_final, classificacao, decisao,
    justificativa_final, plano_desenvolvimento, resp_avaliacao, resumo_periodo, criado_por)
  values (
    coalesce((p_dados ->> 'data_avaliacao')::date, current_date),
    coalesce((p_dados ->> 'periodo_meses')::smallint, v_ind.periodo_meses),
    v_ind.tipo, v_ind.fornecedor_codigo, v_ind.fornecedor_nome, v_ind.fornecedor_cnpj,
    coalesce(p_dados -> 'respostas', '{}'::jsonb),
    coalesce(p_dados -> 'justificativas', '{}'::jsonb),
    coalesce(p_dados -> 'notas_criterio', '{}'::jsonb),
    (p_dados ->> 'nota_final')::numeric,
    p_dados ->> 'classificacao',
    p_dados ->> 'decisao',
    nullif(btrim(p_dados ->> 'justificativa_final'), ''),
    coalesce(p_dados -> 'plano_desenvolvimento', '[]'::jsonb),
    nullif(btrim(p_dados ->> 'resp_avaliacao'), ''),
    coalesce(p_dados -> 'resumo_periodo', '{}'::jsonb) || jsonb_build_object('indicacao_id', v_ind.id, 'indicado_por', v_ind.indicado_por_nome),
    v_uid)
  returning * into v_frm;

  update public.sup_aval_indicacoes
     set status = 'respondida', respondida_em = now(), frm_id = v_frm.id
   where id = v_ind.id;

  v_form := case v_ind.tipo when 'SERVICOS' then 'FRM.SUP-0003' else 'FRM.SUP-0005' end;
  if v_ind.indicado_por is not null then
    insert into public.core_notificacoes (id, user_id, title, description, type, is_read, created_at, context_key)
    values (
      'n_' || replace(gen_random_uuid()::text, '-', ''), v_ind.indicado_por,
      'Avaliação de fornecedor respondida',
      format('%s respondeu a avaliação de %s (%s, %s).',
             coalesce(v_ind.avaliador_nome, 'O avaliador'), v_ind.fornecedor_nome, v_form, coalesce(v_frm.codigo, 'sem código')),
      'success', false, now(), '/suprimentos/avaliacao-fornecedores');
  end if;

  return jsonb_build_object('frm_id', v_frm.id, 'codigo', v_frm.codigo);
end;
$$;

revoke all on function public.sup_aval_indicar_avaliador(text, text, text, text, integer, text[], text) from public, anon;
revoke all on function public.sup_aval_cancelar_indicacao(uuid) from public, anon;
revoke all on function public.sup_aval_indicacao_itens(uuid) from public, anon;
revoke all on function public.sup_aval_responder_indicacao(uuid, jsonb) from public, anon;
revoke all on function public.sup_aval_indicacoes_recontar() from public, anon, authenticated;
grant execute on function public.sup_aval_indicar_avaliador(text, text, text, text, integer, text[], text) to authenticated;
grant execute on function public.sup_aval_cancelar_indicacao(uuid) to authenticated;
grant execute on function public.sup_aval_indicacao_itens(uuid) to authenticated;
grant execute on function public.sup_aval_responder_indicacao(uuid, jsonb) to authenticated;
