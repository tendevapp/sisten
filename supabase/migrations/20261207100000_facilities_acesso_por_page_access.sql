-- Facilities: a liberação manual da Gestão de Acessos passa a valer no banco.
-- Antes a escrita de Veículos Leves era só admin + Adriano, e a tela também
-- ignorava a liberação manual de quem não fosse o Adriano.
-- Espelha canAccessPage (src/lib/pages.ts): override da página vence; sem
-- override, Adriano tem acesso e o hub `facilities` liberado abre o módulo.

CREATE OR REPLACE FUNCTION public.pode_gerir_facilities(p_page_id text DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.core_perfis p
    WHERE p.id = (SELECT auth.uid())::text
      AND (p.status IS NULL OR p.status = 'ativo')
      AND (
        'admin' = ANY(p.roles)
        OR COALESCE(
          (p.page_access->>p_page_id)::boolean,
          (
            lower(p.email) LIKE 'adriano.oliveira%'
            OR lower(p.email) = 'adriano@ten.ind.br'
            OR lower(p.name) LIKE '%adriano da silva costa%'
            OR (lower(p.name) LIKE '%adriano%' AND p.sector_id = '3')
          ),
          false
        ) = true
        OR (
          (p.page_access->>p_page_id) IS NULL
          AND COALESCE((p.page_access->>'facilities')::boolean, false) = true
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.pode_gerir_facilities(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pode_gerir_facilities(text) TO authenticated;

DROP POLICY IF EXISTS fac_veiculos_leves_write ON public.fac_veiculos_leves;
CREATE POLICY fac_veiculos_leves_write ON public.fac_veiculos_leves
  FOR ALL TO authenticated
  USING ((SELECT public.pode_gerir_facilities('facilities_veiculos_leves')))
  WITH CHECK ((SELECT public.pode_gerir_facilities('facilities_veiculos_leves')));
