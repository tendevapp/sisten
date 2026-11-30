-- Marca de coleta realizada na aba Sem MIGO (Diligenciamento / Central de Compras).
-- Permite ao comprador/logistica sinalizar quando o item ja foi coletado pela
-- transportadora, mantendo auditoria de quem marcou e quando.

alter table public.sup_diligenciamento_itens
  add column if not exists coletado boolean not null default false,
  add column if not exists coletado_em timestamptz,
  add column if not exists coletado_por_id text,
  add column if not exists coletado_por_nome text;
