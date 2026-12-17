-- Ava. Fornecedor › Painel › "Solicitar documentos" (certificado ISO ou Termo
-- de Compromisso). O e-mail sai pelo Outlook do comprador (mailto, cópia
-- oculta); aqui fica só o registro de que foi aberto para o fornecedor, para a
-- coluna "Documentos" do painel mostrar quem já recebeu e quem ficou sem envio.
--
-- chave = 'COD:<código SAP sem zeros>' ou 'NOME:<nome normalizado>'
-- (chaveSolicitacao em src/lib/avaliacaoSolicitacaoDocs.ts).

create table if not exists public.sup_aval_solicitacoes_docs (
  id uuid primary key default gen_random_uuid(),
  chave text not null,
  fornecedor_codigo text,
  fornecedor_nome text not null,
  cnpj text,
  emails text not null,
  assunto text not null,
  enviado_por text default (auth.uid())::text references public.core_perfis(id),
  enviado_por_nome text,
  enviado_em timestamptz not null default now()
);

create index if not exists sup_aval_solic_docs_chave_idx
  on public.sup_aval_solicitacoes_docs (chave, enviado_em desc);
create index if not exists sup_aval_solic_docs_enviado_por_idx
  on public.sup_aval_solicitacoes_docs (enviado_por);

alter table public.sup_aval_solicitacoes_docs enable row level security;

drop policy if exists sup_aval_solic_docs_sel on public.sup_aval_solicitacoes_docs;
create policy sup_aval_solic_docs_sel on public.sup_aval_solicitacoes_docs
  for select to authenticated using ((select public.sup_aval_pode_acessar()));

drop policy if exists sup_aval_solic_docs_ins on public.sup_aval_solicitacoes_docs;
create policy sup_aval_solic_docs_ins on public.sup_aval_solicitacoes_docs
  for insert to authenticated
  with check ((select public.sup_aval_pode_acessar()) and enviado_por = (select auth.uid())::text);

-- Desfazer a marca (abriu o Outlook mas não enviou): autor ou admin.
drop policy if exists sup_aval_solic_docs_del on public.sup_aval_solicitacoes_docs;
create policy sup_aval_solic_docs_del on public.sup_aval_solicitacoes_docs
  for delete to authenticated using (public.form_pode_editar(enviado_por));

revoke all on public.sup_aval_solicitacoes_docs from anon;
grant select, insert, delete on public.sup_aval_solicitacoes_docs to authenticated;
