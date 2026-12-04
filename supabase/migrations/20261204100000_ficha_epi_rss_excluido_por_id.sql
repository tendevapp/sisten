-- Retirar item / cancelar Ficha de EPI falhava com
--   insert or update on table "alm_solicitacao_extra" violates foreign key
--   constraint "alm_solicitacao_extra_excluido_por_fkey"
-- quando havia RSS (Retirada sem Saldo) pendente ligada à ficha.
--
-- alm_solicitacao_extra.excluido_por referencia core_perfis(id), mas
-- ssma_ficha_epi_remover_item e o trigger ssma_ficha_epi_cancelada_baixas
-- gravavam ali o NOME de quem retirou (ou 'SSMA'). Passam a gravar o id do
-- perfil (nulo se não houver). Na alm_req_balcao o campo é texto livre e
-- continua com o nome.
do $$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.ssma_ficha_epi_remover_item'::regproc);
  v_novo := regexp_replace(
    v_def,
    'update public\.alm_solicitacao_extra(\s+)set excluido_em = now\(\), excluido_por = coalesce\(v_nome, ''SSMA''\)',
    'update public.alm_solicitacao_extra\1set excluido_em = now(), excluido_por = (select p.id from public.core_perfis p where p.id = v_uid)',
    'g');
  if v_novo = v_def then
    raise exception 'ssma_ficha_epi_remover_item: trecho da RSS não encontrado';
  end if;
  execute v_novo;

  v_def := pg_get_functiondef('public.ssma_ficha_epi_cancelada_baixas'::regproc);
  v_novo := replace(
    v_def,
    'update public.alm_solicitacao_extra set excluido_em = now(), excluido_por = v_por where id = v_s.id',
    'update public.alm_solicitacao_extra set excluido_em = now(), excluido_por = (select p.id from public.core_perfis p where p.id = new.cancelado_por) where id = v_s.id');
  if v_novo = v_def then
    raise exception 'ssma_ficha_epi_cancelada_baixas: trecho da RSS não encontrado';
  end if;
  execute v_novo;
end $$;
