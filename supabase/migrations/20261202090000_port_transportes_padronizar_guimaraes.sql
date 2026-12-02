-- Portaria › Chegada de Transportes (FRM.SGP-0009)
-- Padroniza todas as grafias de Guimarães / Guimaraes para GUIMARAES
-- nos registros existentes e em futuras gravações (online ou fila offline).

create or replace function public.port_transportes_padronizar_empresa()
returns trigger
language plpgsql
as $$
declare
  v_limpo text;
begin
  if new.empresa is null then
    return new;
  end if;

  v_limpo := regexp_replace(upper(btrim(new.empresa)), '\s+', ' ', 'g');

  if translate(v_limpo, 'ÁÀÂÃÄ', 'AAAAA') = 'GUIMARAES' then
    new.empresa := 'GUIMARAES';
  else
    new.empresa := regexp_replace(v_limpo, '\mGUIMAR[AÃÁÂÀ]ES\M', 'GUIMARAES', 'gi');
  end if;

  return new;
end;
$$;

drop trigger if exists trg_port_transportes_padronizar_empresa on public.port_registro_transportes;
create trigger trg_port_transportes_padronizar_empresa
  before insert or update of empresa
  on public.port_registro_transportes
  for each row
  execute function public.port_transportes_padronizar_empresa();

update public.port_registro_transportes
   set empresa = 'GUIMARAES',
       updated_at = now()
 where empresa is not null
   and translate(regexp_replace(upper(btrim(empresa)), '\s+', ' ', 'g'), 'ÁÀÂÃÄ', 'AAAAA') = 'GUIMARAES'
   and empresa is distinct from 'GUIMARAES';
