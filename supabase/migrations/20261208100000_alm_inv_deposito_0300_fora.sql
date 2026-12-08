-- Depósito 0300 (Segregados: validade vencida ou material segregado) sai do
-- saldo do almoxarifado: não entra no saldo comparado na contagem do
-- Inventário Cíclico, no Ctrl+K/QR (alm_situacao_material) nem na escolha de
-- itens. Tudo isso passa por alm_inv_deposito_conta.
-- Espelha DEPOSITOS_FORA_DO_INVENTARIO (src/lib/inventarioCiclico.ts) e
-- DEPOSITOS_EXCLUIDOS_SALDO_CATALOGO (src/lib/almoxCatalogoApi.ts).

CREATE OR REPLACE FUNCTION public.alm_inv_deposito_conta(p_deposito text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select lpad(trim(coalesce(p_deposito, '')), 4, '0') not in ('0105', '0006', '0090', '0300');
$function$;

-- Só a mensagem de recusa muda em alm_inv_inserir_itens.
DO $$
DECLARE
  v_def text := pg_get_functiondef('public.alm_inv_inserir_itens(uuid,jsonb)'::regprocedure);
  v_novo text := replace(v_def, '(0105, 0006 e 0090 ficam fora)', '(0105, 0006, 0090 e 0300 ficam fora)');
BEGIN
  IF v_novo = v_def THEN
    RAISE NOTICE 'alm_inv_inserir_itens: mensagem não encontrada, nada a trocar';
  ELSE
    EXECUTE v_novo;
  END IF;
END $$;
