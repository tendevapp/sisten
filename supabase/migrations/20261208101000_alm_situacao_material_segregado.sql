-- Ctrl+K/QR (alm_situacao_material): com o 0300 fora de alm_inv_deposito_conta,
-- o card perderia a posição 200.SEGREG. O 0300 continua listado em
-- `depositos` com `segregado: true` (e em `saldo_segregado`), mas não soma em
-- `saldo_total` — mesmo desenho do Cadastro de Itens (ehDepositoSegregado).
-- Só três trechos da função mudam; a troca falha se algum não for achado.

DO $$
DECLARE
  v_def text := pg_get_functiondef('public.alm_situacao_material(text)'::regprocedure);
  v_novo text := v_def;
  v_trocas text[][] := array[
    array[
      'where material = v_mat and public.alm_inv_deposito_conta(deposito)',
      'where material = v_mat and (public.alm_inv_deposito_conta(deposito) or lpad(trim(coalesce(deposito, '''')), 4, ''0'') = ''0300'')'
    ],
    array[
      '''saldo_total'', coalesce((select sum(saldo) from estoque), 0),',
      '''saldo_total'', coalesce((select sum(saldo) from estoque where lpad(trim(deposito), 4, ''0'') <> ''0300''), 0),'
        || E'\n    ''saldo_segregado'', coalesce((select sum(saldo) from estoque where lpad(trim(deposito), 4, ''0'') = ''0300''), 0),'
    ],
    array[
      'jsonb_build_object(''deposito'', deposito, ''saldo'', saldo, ''posicao'', posicao)',
      'jsonb_build_object(''deposito'', deposito, ''saldo'', saldo, ''posicao'', posicao, ''segregado'', lpad(trim(deposito), 4, ''0'') = ''0300'')'
    ]
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(v_trocas, 1) LOOP
    IF position(v_trocas[i][1] in v_novo) = 0 THEN
      RAISE EXCEPTION 'alm_situacao_material: trecho % não encontrado', i;
    END IF;
    v_novo := replace(v_novo, v_trocas[i][1], v_trocas[i][2]);
  END LOOP;
  EXECUTE v_novo;
END $$;
