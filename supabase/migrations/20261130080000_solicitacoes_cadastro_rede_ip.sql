-- Solicitacoes de cadastro de rede corporativa quando o usuario faz login
-- a partir de um IP desconhecido e informa que esta na TEN.
-- A escrita acontece exclusivamente via RPC SECURITY DEFINER (usando o IP real
-- dos headers HTTP, sem confiar em valor enviado pelo cliente) e a gestao fica
-- restrita a administradores em Admin > Usuarios > Monitoramento de IPs.

create table if not exists public.core_solicitacoes_ip (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.core_perfis(id) on delete cascade,
  user_name text,
  email text,
  sector_id text,
  ip_address inet not null,
  pais text,
  user_agent text,
  observacao text,
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovada', 'rejeitada')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  resolvido_por text references public.core_perfis(id) on delete set null,
  resolvido_em timestamptz,
  resolucao_tipo text
    check (resolucao_tipo is null or resolucao_tipo in ('corporativo', 'confiavel_usuario', 'rejeitada'))
);

create index if not exists idx_core_solicitacoes_ip_status_criado
  on public.core_solicitacoes_ip (status, criado_em desc);

create index if not exists idx_core_solicitacoes_ip_ip
  on public.core_solicitacoes_ip (ip_address);

create unique index if not exists idx_core_solicitacoes_ip_pendente_unico
  on public.core_solicitacoes_ip (user_id, ip_address)
  where status = 'pendente';

alter table public.core_solicitacoes_ip enable row level security;

drop policy if exists core_solicitacoes_ip_admin_all on public.core_solicitacoes_ip;
create policy core_solicitacoes_ip_admin_all
  on public.core_solicitacoes_ip
  for all
  to authenticated
  using (public.has_role('admin'))
  with check (public.has_role('admin'));

revoke all on public.core_solicitacoes_ip from public, anon;
grant select, insert, update, delete on public.core_solicitacoes_ip to authenticated, service_role;

-- View administrativa com IP em texto, dados atualizados do perfil e indicador se o IP ja esta na whitelist.
create or replace view public.vw_core_solicitacoes_ip
with (security_invoker = on) as
select
  s.id,
  s.user_id,
  coalesce(p.name, s.user_name) as user_name,
  coalesce(p.email, s.email) as email,
  coalesce(p.sector_id, s.sector_id) as sector_id,
  host(s.ip_address) as ip_texto,
  s.pais,
  s.user_agent,
  s.observacao,
  s.status,
  s.criado_em,
  s.atualizado_em,
  s.resolvido_por,
  resolv.name as resolvido_por_nome,
  s.resolvido_em,
  s.resolucao_tipo,
  exists (
    select 1
    from public.core_ips_confiaveis c
    where c.ativo = true
      and s.ip_address <<= c.cidr
  ) as ja_na_whitelist
from public.core_solicitacoes_ip s
left join public.core_perfis p
  on p.id = s.user_id
left join public.core_perfis resolv
  on resolv.id = s.resolvido_por;

revoke all on public.vw_core_solicitacoes_ip from public, anon;
grant select on public.vw_core_solicitacoes_ip to authenticated, service_role;

-- Atualiza registrar_acesso_ip para tambem devolver a classificacao atual do IP
-- e se ja existe solicitacao pendente do usuario para este IP.
create or replace function public.registrar_acesso_ip(
  p_tipo_evento text default 'sessao',
  p_session_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text;
  v_headers jsonb;
  v_raw_ip text;
  v_clean_ip text;
  v_ip inet;
  v_ua text;
  v_pais text;
  v_tipo text;
  v_session text;
  v_user_name text;
  v_email text;
  v_ultimo_ip inet;
  v_existing_id uuid;
  v_classificacao text;
  v_solicitacao_pendente boolean;
begin
  v_uid := auth.uid()::text;
  if v_uid is null or v_uid = '' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_autenticado');
  end if;

  v_tipo := case
    when p_tipo_evento in ('login', 'sessao', 'troca_ip') then p_tipo_evento
    else 'sessao'
  end;
  v_session := nullif(left(trim(coalesce(p_session_id, '')), 120), '');

  begin
    v_headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_raw_ip := nullif(trim(coalesce(v_headers->>'cf-connecting-ip', '')), '');
  if v_raw_ip is null then
    v_raw_ip := nullif(trim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), '');
  end if;
  if v_raw_ip is null then
    v_raw_ip := nullif(trim(coalesce(v_headers->>'x-real-ip', '')), '');
  end if;

  if v_raw_ip is null then
    return jsonb_build_object('ok', false, 'motivo', 'ip_indisponivel');
  end if;

  v_clean_ip := v_raw_ip;
  if v_clean_ip ~ '^\[[0-9a-fA-F:]+\](:\d+)?$' then
    v_clean_ip := regexp_replace(v_clean_ip, '^\[([0-9a-fA-F:]+)\](:\d+)?$', '\1');
  elsif v_clean_ip ~ '^\d{1,3}(\.\d{1,3}){3}:\d+$' then
    v_clean_ip := split_part(v_clean_ip, ':', 1);
  end if;

  begin
    v_ip := v_clean_ip::inet;
  exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'ip_invalido');
  end;

  v_ua := nullif(left(trim(coalesce(v_headers->>'user-agent', '')), 300), '');
  v_pais := nullif(upper(left(trim(coalesce(v_headers->>'cf-ipcountry', '')), 10)), '');

  select p.name, p.email
    into v_user_name, v_email
  from public.core_perfis p
  where p.id = v_uid;

  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'perfil_nao_encontrado');
  end if;

  select a.ip_address
    into v_ultimo_ip
  from public.core_acessos_ip a
  where a.user_id = v_uid
  order by a.ultimo_visto_em desc
  limit 1;

  if v_tipo = 'sessao' and v_ultimo_ip is not null and v_ultimo_ip <> v_ip then
    v_tipo := 'troca_ip';
  end if;

  if v_tipo = 'login' then
    select a.id
      into v_existing_id
    from public.core_acessos_ip a
    where a.user_id = v_uid
      and a.ip_address = v_ip
      and a.ultimo_visto_em >= now() - interval '2 minutes'
    order by a.ultimo_visto_em desc
    limit 1;
  else
    select a.id
      into v_existing_id
    from public.core_acessos_ip a
    where a.user_id = v_uid
      and a.ip_address = v_ip
      and (
        (v_session is not null and a.session_id = v_session)
        or a.ultimo_visto_em >= now() - interval '30 minutes'
      )
    order by a.ultimo_visto_em desc
    limit 1;
  end if;

  if v_existing_id is not null then
    update public.core_acessos_ip
       set ultimo_visto_em = now(),
           ocorrencias = ocorrencias + 1,
           user_name = coalesce(v_user_name, user_name),
           email = coalesce(v_email, email),
           user_agent = coalesce(v_ua, user_agent),
           pais = coalesce(v_pais, pais),
           session_id = coalesce(v_session, session_id)
     where id = v_existing_id;
  else
    insert into public.core_acessos_ip (
      user_id,
      user_name,
      email,
      ip_address,
      session_id,
      tipo_evento,
      user_agent,
      pais
    ) values (
      v_uid,
      v_user_name,
      v_email,
      v_ip,
      v_session,
      v_tipo,
      v_ua,
      v_pais
    );
  end if;

  if exists (
    select 1
    from public.core_ips_confiaveis c
    where c.ativo = true
      and v_ip <<= c.cidr
  ) then
    v_classificacao := 'corporativo';
  elsif exists (
    select 1
    from public.core_usuarios_ips_conhecidos u
    where u.user_id = v_uid
      and u.ip_address = v_ip
  ) then
    v_classificacao := 'confiavel_usuario';
  else
    v_classificacao := 'desconhecido';
  end if;

  select exists (
    select 1
    from public.core_solicitacoes_ip s
    where s.user_id = v_uid
      and s.ip_address = v_ip
      and s.status = 'pendente'
  ) into v_solicitacao_pendente;

  return jsonb_build_object(
    'ok', true,
    'ip', host(v_ip),
    'tipo_evento', v_tipo,
    'pais', v_pais,
    'classificacao', v_classificacao,
    'solicitacao_pendente', v_solicitacao_pendente
  );
end;
$$;

revoke execute on function public.registrar_acesso_ip(text, text) from public, anon;
grant execute on function public.registrar_acesso_ip(text, text) to authenticated, service_role;

-- RPC server-side para o usuario solicitar o cadastro da rede atual como rede da TEN.
create or replace function public.solicitar_cadastro_rede_ip(
  p_observacao text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text;
  v_headers jsonb;
  v_raw_ip text;
  v_clean_ip text;
  v_ip inet;
  v_ua text;
  v_pais text;
  v_obs text;
  v_user_name text;
  v_email text;
  v_sector_id text;
  v_existing_id uuid;
  v_new_id uuid;
begin
  v_uid := auth.uid()::text;
  if v_uid is null or v_uid = '' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_autenticado');
  end if;

  begin
    v_headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_raw_ip := nullif(trim(coalesce(v_headers->>'cf-connecting-ip', '')), '');
  if v_raw_ip is null then
    v_raw_ip := nullif(trim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), '');
  end if;
  if v_raw_ip is null then
    v_raw_ip := nullif(trim(coalesce(v_headers->>'x-real-ip', '')), '');
  end if;

  if v_raw_ip is null then
    return jsonb_build_object('ok', false, 'motivo', 'ip_indisponivel');
  end if;

  v_clean_ip := v_raw_ip;
  if v_clean_ip ~ '^\[[0-9a-fA-F:]+\](:\d+)?$' then
    v_clean_ip := regexp_replace(v_clean_ip, '^\[([0-9a-fA-F:]+)\](:\d+)?$', '\1');
  elsif v_clean_ip ~ '^\d{1,3}(\.\d{1,3}){3}:\d+$' then
    v_clean_ip := split_part(v_clean_ip, ':', 1);
  end if;

  begin
    v_ip := v_clean_ip::inet;
  exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'ip_invalido');
  end;

  if exists (
    select 1
    from public.core_ips_confiaveis c
    where c.ativo = true
      and v_ip <<= c.cidr
  ) then
    return jsonb_build_object(
      'ok', true,
      'ip', host(v_ip),
      'ja_confiavel', true,
      'ja_pendente', false
    );
  end if;

  v_ua := nullif(left(trim(coalesce(v_headers->>'user-agent', '')), 300), '');
  v_pais := nullif(upper(left(trim(coalesce(v_headers->>'cf-ipcountry', '')), 10)), '');
  v_obs := nullif(left(trim(coalesce(p_observacao, '')), 300), '');

  select p.name, p.email, p.sector_id
    into v_user_name, v_email, v_sector_id
  from public.core_perfis p
  where p.id = v_uid;

  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'perfil_nao_encontrado');
  end if;

  select s.id
    into v_existing_id
  from public.core_solicitacoes_ip s
  where s.user_id = v_uid
    and s.ip_address = v_ip
    and s.status = 'pendente'
  limit 1;

  if v_existing_id is not null then
    update public.core_solicitacoes_ip
       set atualizado_em = now(),
           user_name = coalesce(v_user_name, user_name),
           email = coalesce(v_email, email),
           sector_id = coalesce(v_sector_id, sector_id),
           pais = coalesce(v_pais, pais),
           user_agent = coalesce(v_ua, user_agent),
           observacao = coalesce(v_obs, observacao)
     where id = v_existing_id;

    return jsonb_build_object(
      'ok', true,
      'id', v_existing_id,
      'ip', host(v_ip),
      'pais', v_pais,
      'ja_pendente', true,
      'ja_confiavel', false
    );
  end if;

  insert into public.core_solicitacoes_ip (
    user_id,
    user_name,
    email,
    sector_id,
    ip_address,
    pais,
    user_agent,
    observacao,
    status
  ) values (
    v_uid,
    v_user_name,
    v_email,
    v_sector_id,
    v_ip,
    v_pais,
    v_ua,
    v_obs,
    'pendente'
  )
  returning id into v_new_id;

  return jsonb_build_object(
    'ok', true,
    'id', v_new_id,
    'ip', host(v_ip),
    'pais', v_pais,
    'ja_pendente', false,
    'ja_confiavel', false
  );
end;
$$;

revoke execute on function public.solicitar_cadastro_rede_ip(text) from public, anon;
grant execute on function public.solicitar_cadastro_rede_ip(text) to authenticated, service_role;
