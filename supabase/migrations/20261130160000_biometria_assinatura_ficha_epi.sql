-- Assinatura por digital na Ficha de EPI (plano:
-- docs/superpowers/specs/2026-11-30-assinatura-biometrica-epi-design.md).
--
-- Quem decide se a digital confere é a Edge Function `biometria` (motor NBIS
-- em WASM). O banco guarda:
--   bio.digitais          amostras do cadastro (template + caminho da imagem).
--                         Schema PRIVADO: nem anon nem authenticated enxergam;
--                         só as funções abaixo, chamadas pela Edge Function
--                         com service_role.
--   bio_assinaturas       uma linha por documento assinado: escore, hashes,
--                         imagem e comprovante selado (bucket privado
--                         `biometria`), encadeada por hash (registro anterior
--                         entra no hash do seguinte). Imutável.
--   ssma_fichas_epi       ganha assinatura_tipo ('desenho' | 'biometria') e o
--                         vínculo com bio_assinaturas. Ficha biométrica não
--                         guarda imagem em assinatura_colaborador (a tabela é
--                         lida por todo o SSMA; digital é dado sensível).

create schema if not exists bio;
revoke all on schema bio from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Cadastro das digitais
-- ---------------------------------------------------------------------
create table if not exists bio.digitais (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid not null references public.rh_pessoas(id) on delete restrict,
  -- ISO/IEC 19794: 1 polegar D, 2 indicador D, 3 médio D, 4 anelar D,
  -- 5 mínimo D, 6 polegar E, 7 indicador E, 8 médio E, 9 anelar E, 10 mínimo E
  dedo smallint not null check (dedo between 1 and 10),
  amostra smallint not null check (amostra between 1 and 8),
  template bytea not null,
  motor text not null,
  nfiq smallint,
  imagem_path text not null,
  hash_imagem text not null,
  termo_confirmado boolean not null check (termo_confirmado),
  cadastrado_por text not null,
  cadastrado_por_nome text,
  cadastrado_em timestamptz not null default now(),
  revogado_em timestamptz,
  revogado_por text,
  revogado_motivo text
);
create index if not exists bio_digitais_pessoa_ativas_idx on bio.digitais (pessoa_id, dedo) where revogado_em is null;

revoke all on table bio.digitais from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Assinaturas (evidência) — imutável e encadeada
-- ---------------------------------------------------------------------
create table if not exists public.bio_assinaturas (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  documento_tipo text not null check (documento_tipo in ('ssma_ficha_epi')),
  documento_id uuid not null,
  documento_codigo text not null,
  pessoa_id uuid not null references public.rh_pessoas(id) on delete restrict,
  dedo smallint,
  escore integer not null,
  limiar integer not null,
  motor text not null,
  nfiq smallint,
  hash_documento text not null,
  hash_imagem text not null,
  imagem_path text not null,
  comprovante_path text,
  hash_comprovante text,
  impressao_certificado text,
  selo_provisorio boolean not null default false,
  carimbo_tsa text,
  carimbo_em timestamptz,
  leitor_uid text,
  estacao text,
  operador_id text not null,
  operador_nome text,
  verificado_em timestamptz not null default now(),
  hash_anterior text,
  hash_registro text not null
);
create index if not exists bio_assinaturas_documento_idx on public.bio_assinaturas (documento_tipo, documento_id);
create index if not exists bio_assinaturas_pessoa_idx on public.bio_assinaturas (pessoa_id, verificado_em desc);

revoke all on table public.bio_assinaturas from public, anon, authenticated;
grant select on table public.bio_assinaturas to authenticated;
alter table public.bio_assinaturas enable row level security;
drop policy if exists bio_assinaturas_select on public.bio_assinaturas;
create policy bio_assinaturas_select on public.bio_assinaturas for select to authenticated
using ((select public.ssma_book_epis_pode_acessar()));

-- Imutável: nem update nem delete, para ninguém (correção = nova migration).
create or replace function public.bio_assinaturas_imutavel()
returns trigger language plpgsql as $$
begin
  raise exception 'Registro de assinatura biométrica é imutável.' using errcode = '42501';
end;
$$;
drop trigger if exists trg_bio_assinaturas_imutavel on public.bio_assinaturas;
create trigger trg_bio_assinaturas_imutavel
  before update or delete on public.bio_assinaturas
  for each row execute function public.bio_assinaturas_imutavel();

-- ---------------------------------------------------------------------
-- Ficha de EPI: tipo de assinatura
-- ---------------------------------------------------------------------
alter table public.ssma_fichas_epi
  add column if not exists assinatura_tipo text not null default 'desenho',
  add column if not exists assinatura_biometrica_id uuid references public.bio_assinaturas(id);

alter table public.ssma_fichas_epi drop constraint if exists ssma_fichas_epi_assinatura_tipo_check;
alter table public.ssma_fichas_epi
  add constraint ssma_fichas_epi_assinatura_tipo_check check (assinatura_tipo in ('desenho', 'biometria'));

alter table public.ssma_fichas_epi drop constraint if exists ssma_fichas_epi_assinatura_check;
alter table public.ssma_fichas_epi
  add constraint ssma_fichas_epi_assinatura_check check (
    origem = 'HISTORICO_PAPEL'
    or (assinatura_pendente and assinatura_colaborador is null)
    or (not assinatura_pendente and assinatura_tipo = 'desenho'
        and coalesce(assinatura_colaborador like 'data:image/png;base64,%', false))
    or (not assinatura_pendente and assinatura_tipo = 'biometria'
        and assinatura_colaborador is null and assinatura_biometrica_id is not null)
  );

-- ---------------------------------------------------------------------
-- Bucket privado: imagens do cadastro, leituras das assinaturas e
-- comprovantes selados. Sem policy para authenticated: só service_role.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('biometria', 'biometria', false)
on conflict (id) do update set public = false;

-- ---------------------------------------------------------------------
-- Situação do cadastro (para a tela): só metadados, nunca template/imagem.
-- ---------------------------------------------------------------------
create or replace function public.bio_situacao_pessoa(p_pessoa_id uuid)
returns table (dedo smallint, amostras integer, cadastrado_em timestamptz, cadastrado_por_nome text)
language sql
stable
security definer
set search_path = public, bio, pg_temp
as $$
  select d.dedo, count(*)::integer, max(d.cadastrado_em), max(d.cadastrado_por_nome)
    from bio.digitais d
   where d.pessoa_id = p_pessoa_id
     and d.revogado_em is null
     and exists (select 1 from public.core_perfis p where p.id = auth.uid()::text and p.status = 'ativo')
   group by d.dedo
   order by d.dedo;
$$;
revoke all on function public.bio_situacao_pessoa(uuid) from public, anon;
grant execute on function public.bio_situacao_pessoa(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Funções da Edge Function (service_role apenas)
-- ---------------------------------------------------------------------

-- Templates ativos de uma pessoa (base64) para a conferência 1:1.
create or replace function public.bio_templates_pessoa(p_pessoa_id uuid)
returns table (id uuid, dedo smallint, amostra smallint, motor text, template text, imagem_path text)
language sql
stable
security definer
set search_path = public, bio, pg_temp
as $$
  select d.id, d.dedo, d.amostra, d.motor, encode(d.template, 'base64'), d.imagem_path
    from bio.digitais d
   where d.pessoa_id = p_pessoa_id and d.revogado_em is null
   order by d.dedo, d.amostra;
$$;
revoke all on function public.bio_templates_pessoa(uuid) from public, anon, authenticated;
grant execute on function public.bio_templates_pessoa(uuid) to service_role;

-- Templates de OUTRAS pessoas, paginado por id, para a busca 1:N do cadastro
-- (o dedo já pertence a alguém?).
create or replace function public.bio_templates_outros(p_pessoa_id uuid, p_apos uuid, p_limite integer)
returns table (id uuid, pessoa_id uuid, dedo smallint, template text)
language sql
stable
security definer
set search_path = public, bio, pg_temp
as $$
  select d.id, d.pessoa_id, d.dedo, encode(d.template, 'base64')
    from bio.digitais d
   where d.pessoa_id <> p_pessoa_id
     and d.revogado_em is null
     and (p_apos is null or d.id > p_apos)
   order by d.id
   limit least(greatest(p_limite, 1), 2000);
$$;
revoke all on function public.bio_templates_outros(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.bio_templates_outros(uuid, uuid, integer) to service_role;

-- Grava o cadastro de um dedo: revoga o anterior do mesmo dedo e insere as
-- amostras. p = { pessoa_id, dedo, operador_id, operador_nome,
--   amostras: [{ amostra, template(base64), motor, nfiq, imagem_path, hash_imagem }] }
create or replace function public.bio_cadastrar_dedo(p jsonb)
returns integer
language plpgsql
security definer
set search_path = public, bio, pg_temp
as $$
declare
  v_pessoa uuid := (p ->> 'pessoa_id')::uuid;
  v_dedo smallint := (p ->> 'dedo')::smallint;
  v_n integer;
begin
  if not exists (select 1 from public.rh_pessoas where id = v_pessoa) then
    raise exception 'Colaborador não encontrado.' using errcode = 'P0002';
  end if;
  if jsonb_array_length(coalesce(p -> 'amostras', '[]'::jsonb)) < 3 then
    raise exception 'O cadastro precisa de ao menos 3 amostras.' using errcode = '22023';
  end if;

  update bio.digitais
     set revogado_em = now(), revogado_por = p ->> 'operador_id', revogado_motivo = 'Recadastro'
   where pessoa_id = v_pessoa and dedo = v_dedo and revogado_em is null;

  insert into bio.digitais (pessoa_id, dedo, amostra, template, motor, nfiq, imagem_path, hash_imagem,
                            termo_confirmado, cadastrado_por, cadastrado_por_nome)
  select v_pessoa, v_dedo, (a ->> 'amostra')::smallint, decode(a ->> 'template', 'base64'), a ->> 'motor',
         nullif(a ->> 'nfiq', '')::smallint, a ->> 'imagem_path', a ->> 'hash_imagem',
         true, p ->> 'operador_id', p ->> 'operador_nome'
    from jsonb_array_elements(p -> 'amostras') a;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.bio_cadastrar_dedo(jsonb) from public, anon, authenticated;
grant execute on function public.bio_cadastrar_dedo(jsonb) to service_role;

-- Registra a assinatura biométrica de uma ficha PENDENTE: grava a evidência
-- encadeada e fecha a ficha, na mesma transação. A cadeia usa trava
-- (advisory lock) para dois balcões não gerarem o mesmo "anterior".
create or replace function public.bio_registrar_assinatura_ficha_epi(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_ficha record;
  v_anterior text;
  v_id uuid;
  v_conteudo text;
  v_hash text;
begin
  select id, codigo, pessoa_id, status, assinatura_pendente into v_ficha
    from public.ssma_fichas_epi where id = (p ->> 'ficha_id')::uuid for update;
  if not found then
    raise exception 'Ficha não encontrada.' using errcode = 'P0002';
  end if;
  if v_ficha.status <> 'ATIVA' then
    raise exception 'Ficha cancelada não pode ser assinada.' using errcode = '22023';
  end if;
  if not v_ficha.assinatura_pendente then
    raise exception 'Esta ficha já está assinada.' using errcode = '22023';
  end if;
  if v_ficha.pessoa_id <> (p ->> 'pessoa_id')::uuid then
    raise exception 'A digital é de outro colaborador.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('bio_assinaturas_cadeia'));
  select hash_registro into v_anterior from public.bio_assinaturas order by seq desc limit 1;

  v_conteudo := concat_ws('|',
    coalesce(v_anterior, 'INICIO'), 'ssma_ficha_epi', v_ficha.id::text, v_ficha.codigo, v_ficha.pessoa_id::text,
    p ->> 'escore', p ->> 'limiar', p ->> 'motor', p ->> 'hash_documento', p ->> 'hash_imagem',
    coalesce(p ->> 'hash_comprovante', ''), p ->> 'operador_id', p ->> 'verificado_em');
  v_hash := encode(extensions.digest(convert_to(v_conteudo, 'UTF8'), 'sha256'), 'hex');

  insert into public.bio_assinaturas (
    documento_tipo, documento_id, documento_codigo, pessoa_id, dedo, escore, limiar, motor, nfiq,
    hash_documento, hash_imagem, imagem_path, comprovante_path, hash_comprovante, impressao_certificado,
    selo_provisorio, carimbo_tsa, carimbo_em, leitor_uid, estacao, operador_id, operador_nome,
    verificado_em, hash_anterior, hash_registro
  ) values (
    'ssma_ficha_epi', v_ficha.id, v_ficha.codigo, v_ficha.pessoa_id, nullif(p ->> 'dedo', '')::smallint,
    (p ->> 'escore')::integer, (p ->> 'limiar')::integer, p ->> 'motor', nullif(p ->> 'nfiq', '')::smallint,
    p ->> 'hash_documento', p ->> 'hash_imagem', p ->> 'imagem_path', p ->> 'comprovante_path',
    p ->> 'hash_comprovante', p ->> 'impressao_certificado', coalesce((p ->> 'selo_provisorio')::boolean, false),
    p ->> 'carimbo_tsa', nullif(p ->> 'carimbo_em', '')::timestamptz, p ->> 'leitor_uid', p ->> 'estacao',
    p ->> 'operador_id', p ->> 'operador_nome', (p ->> 'verificado_em')::timestamptz, v_anterior, v_hash
  ) returning id into v_id;

  update public.ssma_fichas_epi
     set assinatura_tipo = 'biometria',
         assinatura_biometrica_id = v_id,
         assinatura_colaborador = null,
         assinatura_pendente = false,
         assinado_em = (p ->> 'verificado_em')::timestamptz
   where id = v_ficha.id;

  return v_id;
end;
$$;
revoke all on function public.bio_registrar_assinatura_ficha_epi(jsonb) from public, anon, authenticated;
grant execute on function public.bio_registrar_assinatura_ficha_epi(jsonb) to service_role;

notify pgrst, 'reload schema';
