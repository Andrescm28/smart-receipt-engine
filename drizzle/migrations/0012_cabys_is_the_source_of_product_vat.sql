-- CABYS is the single source of a product's VAT: the server derives tax_rate, tax_code and tax_rate_code from the catalogue.
-- Additive only: nothing is dropped and no sale, line or document snapshot is rewritten.

-- 1. Keep the catalogue's original tax cell so that "Exento" is never confused with an unexplained 0.
ALTER TABLE public.cabys_codes ADD COLUMN IF NOT EXISTS tax_raw text;
COMMENT ON COLUMN public.cabys_codes.tax_raw IS 'Valor original de la celda Impuesto del catálogo oficial (p. ej. 0.13, 1%, Exento).';
-- Backfill from the official workbook already imported (values checked code by code against the file).
UPDATE public.cabys_codes SET tax_raw = 'Exento' WHERE tax_raw IS NULL AND tax_rate = 0 AND source = 'admin_upload' AND code IN ('2712001010100','2712001010200','2712001020100','2712001020200','2719001000200','2719004010000','2719004990200','3219305000100','3219306000100','3221000000000','3222000000100','3222000000200','3222000000300','3222000009900','3229100000000','3229200000000','3229900000100','3229900009900','3466401030100','3466499030100','3466499039900','3532201990800','3532304000200','3532304000300','3532304000700','3532399000200');
UPDATE public.cabys_codes SET tax_raw = '13%' WHERE tax_raw IS NULL AND tax_rate = 13 AND source = 'admin_upload' AND code IN ('2118401010109','2118401010199','2118401019902','2118401019903','2118401019904','2118401019905','2118401019999','2118401990001','2118401990002','2118401990003','2118401990004','2118401990005','2118401990006','2118401990099','2118402000109','2118402000110','2118402000199','2118402009902','2118402009903','2118402009904','2118402009905','2118402009906','2118402009999','2118403000102','2118403000199','2118403009901','2118403009902','2118403009903','2118403009904','2118403009999','2118499010099','2118499990099');
UPDATE public.cabys_codes SET tax_raw = '1%' WHERE tax_raw IS NULL AND tax_rate = 1 AND source = 'admin_upload' AND code IN ('2118401010101','2118401010103','2118401010105','2118401010107','2118401010110','2118401010111','2118401019901','2118401019906','2118401019907','2118402000101','2118402000103','2118402000105','2118402000107','2118402000111','2118402009901','2118402009907','2118403000103','2118403000105','2118403000107','2118499010001','2399104000100');
UPDATE public.cabys_codes SET tax_raw = trim(trailing '0' from (tax_rate / 100)::text) WHERE tax_raw IS NULL AND tax_rate IN (1, 2, 4, 13) AND source = 'admin_upload';

-- 2. Catalogue rate -> GTI CodigoTarifa. A 0 that the catalogue does not call "Exento" has no code and blocks emission.
CREATE OR REPLACE FUNCTION public.cabys_tarifa_code(_rate numeric, _raw text)
 RETURNS smallint LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $function$
  SELECT (CASE WHEN _rate = 1 THEN 2 WHEN _rate = 2 THEN 3 WHEN _rate = 4 THEN 4 WHEN _rate = 13 THEN 8 WHEN _rate = 0.5 THEN 9
    WHEN _rate = 0 AND lower(btrim(coalesce(_raw, ''))) IN ('exento', 'exenta') THEN 10 END)::smallint
$function$;

-- 3. Auditable history of every change of a product's CABYS or VAT.
CREATE TABLE IF NOT EXISTS public.product_tax_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  product_code text,
  product_name text,
  cabys_before text,
  cabys_after text,
  tax_rate_before numeric,
  tax_rate_after numeric,
  tax_rate_code_before smallint,
  tax_rate_code_after smallint,
  reason text NOT NULL,
  cabys_version_id uuid,
  changed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_tax_changes_product_idx ON public.product_tax_changes (product_id, created_at DESC);
GRANT SELECT ON public.product_tax_changes TO authenticated;
GRANT ALL ON public.product_tax_changes TO service_role;
ALTER TABLE public.product_tax_changes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Back office reads product tax changes" ON public.product_tax_changes;
CREATE POLICY "Back office reads product tax changes" ON public.product_tax_changes FOR SELECT TO authenticated
  USING ((select public.auth_has_role('admin')) OR (select public.auth_has_role('inventory')) OR (select public.auth_has_role('accountant')));
DROP TRIGGER IF EXISTS trg_product_tax_changes_append_only ON public.product_tax_changes;
CREATE OR REPLACE FUNCTION public.product_tax_changes_append_only()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'El historial de cambios de impuesto no se puede modificar ni borrar';
END $function$;
REVOKE ALL ON FUNCTION public.product_tax_changes_append_only() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_product_tax_changes_append_only BEFORE UPDATE OR DELETE ON public.product_tax_changes
  FOR EACH ROW EXECUTE FUNCTION public.product_tax_changes_append_only();

-- 4. Products: whatever the client sends for tax_rate, tax_code, tax_rate_code or the confirmation stamp is replaced
--    with the values of the product's CABYS code. Without a code the product carries the general 13 % and cannot be emitted.
CREATE OR REPLACE FUNCTION public.products_fiscal_stamp()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.cabys_codes; v_code smallint; v_assign boolean; v_changed boolean;
BEGIN
  v_assign := TG_OP = 'INSERT' OR NEW.cabys_code IS DISTINCT FROM OLD.cabys_code;
  IF NEW.cabys_code IS NULL THEN
    NEW.tax_code := NULL; NEW.tax_rate_code := NULL; NEW.tax_rate := 13;
  ELSE
    SELECT * INTO c FROM public.cabys_codes WHERE code = NEW.cabys_code;
    IF NOT FOUND THEN RAISE EXCEPTION 'El código CABYS % no está en el catálogo cargado', NEW.cabys_code; END IF;
    IF v_assign AND NOT c.active THEN RAISE EXCEPTION 'El código CABYS % no está vigente en el catálogo', NEW.cabys_code; END IF;
    v_code := CASE WHEN c.active THEN public.cabys_tarifa_code(c.tax_rate, c.tax_raw) END;
    IF v_code IS NULL THEN
      NEW.tax_code := NULL; NEW.tax_rate_code := NULL; NEW.tax_rate := coalesce(c.tax_rate, 13);
    ELSE
      NEW.tax_code := 1; NEW.tax_rate_code := v_code; NEW.tax_rate := public.gti_tarifa_pct(v_code);
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN v_changed := true;
  ELSE v_changed := NEW.cabys_code IS DISTINCT FROM OLD.cabys_code OR NEW.tax_code IS DISTINCT FROM OLD.tax_code
    OR NEW.tax_rate_code IS DISTINCT FROM OLD.tax_rate_code OR NEW.gti_unit_code IS DISTINCT FROM OLD.gti_unit_code
    OR NEW.is_service IS DISTINCT FROM OLD.is_service OR NEW.tax_rate IS DISTINCT FROM OLD.tax_rate;
  END IF;
  IF v_changed THEN
    IF NEW.cabys_code IS NOT NULL AND NEW.tax_code IS NOT NULL AND NEW.tax_rate_code IS NOT NULL AND NEW.gti_unit_code IS NOT NULL THEN
      NEW.fiscal_confirmed_at := now(); NEW.fiscal_confirmed_by := auth.uid();
    ELSE
      NEW.fiscal_confirmed_at := NULL; NEW.fiscal_confirmed_by := NULL;
    END IF;
  ELSE
    NEW.fiscal_confirmed_at := OLD.fiscal_confirmed_at; NEW.fiscal_confirmed_by := OLD.fiscal_confirmed_by;
  END IF;

  IF (TG_OP = 'INSERT' AND NEW.cabys_code IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND (NEW.cabys_code IS DISTINCT FROM OLD.cabys_code OR NEW.tax_rate IS DISTINCT FROM OLD.tax_rate
                               OR NEW.tax_rate_code IS DISTINCT FROM OLD.tax_rate_code)) THEN
    INSERT INTO public.product_tax_changes (product_id, product_code, product_name, cabys_before, cabys_after, tax_rate_before, tax_rate_after,
      tax_rate_code_before, tax_rate_code_after, reason, cabys_version_id, changed_by)
    VALUES (NEW.id, NEW.code, NEW.name, CASE WHEN TG_OP = 'UPDATE' THEN OLD.cabys_code END, NEW.cabys_code,
      CASE WHEN TG_OP = 'UPDATE' THEN OLD.tax_rate END, NEW.tax_rate, CASE WHEN TG_OP = 'UPDATE' THEN OLD.tax_rate_code END, NEW.tax_rate_code,
      CASE WHEN NEW.cabys_code IS NULL THEN 'Se quitó el código CABYS; queda con la tarifa general y sin clasificación'
           WHEN v_assign THEN 'Asignación de código CABYS'
           WHEN NOT c.active THEN 'El código CABYS dejó de estar vigente en el catálogo'
           ELSE 'Cambio de tarifa en el catálogo CABYS' END,
      c.version_id, auth.uid());
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.products_fiscal_stamp() FROM PUBLIC, anon, authenticated;

-- 5. When the official catalogue changes a rate or retires a code, products that use it follow in the same transaction.
--    Net prices, sales, lines and issued documents are not touched.
CREATE OR REPLACE FUNCTION public.cabys_codes_sync_products()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_code smallint;
BEGIN
  IF NEW.tax_rate IS DISTINCT FROM OLD.tax_rate OR NEW.tax_raw IS DISTINCT FROM OLD.tax_raw OR NEW.active IS DISTINCT FROM OLD.active THEN
    v_code := CASE WHEN NEW.active THEN public.cabys_tarifa_code(NEW.tax_rate, NEW.tax_raw) END;
    UPDATE public.products SET updated_at = now()
    WHERE cabys_code = NEW.code
      AND (tax_rate_code IS DISTINCT FROM v_code
           OR tax_rate IS DISTINCT FROM CASE WHEN v_code IS NULL THEN coalesce(NEW.tax_rate, 13) ELSE public.gti_tarifa_pct(v_code) END);
  END IF;
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public.cabys_codes_sync_products() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_cabys_codes_sync_products ON public.cabys_codes;
CREATE TRIGGER trg_cabys_codes_sync_products AFTER UPDATE ON public.cabys_codes
  FOR EACH ROW EXECUTE FUNCTION public.cabys_codes_sync_products();

-- 6. Catalogue search that also returns the derived GTI rate code (the older cabys_search stays for the published app).
CREATE OR REPLACE FUNCTION public.cabys_search_fiscal(p_query text, p_limit integer DEFAULT 20)
 RETURNS TABLE(code text, description text, tax_rate numeric, tax_rate_code smallint, tax_raw text, category_1 text)
 LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
  SELECT c.code, c.description, c.tax_rate, public.cabys_tarifa_code(c.tax_rate, c.tax_raw), c.tax_raw, c.category_1
  FROM public.cabys_codes c
  WHERE c.active AND char_length(btrim(coalesce(p_query, ''))) >= 2
    AND (c.code LIKE btrim(p_query) || '%' OR c.description_search LIKE '%' || public.cabys_normalize(btrim(p_query)) || '%')
  ORDER BY (c.code = btrim(p_query)) DESC, char_length(c.description), c.code
  LIMIT least(greatest(coalesce(p_limit, 20), 1), 50)
$function$;
REVOKE EXECUTE ON FUNCTION public.cabys_search_fiscal(text, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cabys_search_fiscal(text, integer) TO authenticated, service_role;
COMMENT ON FUNCTION public.cabys_search(text, integer) IS 'DEPRECATED: replaced by cabys_search_fiscal';

-- 7. The catalogue import keeps the original tax cell.
CREATE OR REPLACE FUNCTION public.cabys_import_batch(p_run_id uuid, p_rows jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_run public.cabys_import_runs; v_r jsonb; v_code text; v_desc text; v_rate numeric; v_cats jsonb; v_raw text;
  v_old public.cabys_codes; v_ins integer := 0; v_upd integer := 0; v_same integer := 0; v_rej integer := 0;
BEGIN
  IF NOT public.auth_has_role('admin') THEN RAISE EXCEPTION 'Solo el administrador puede importar el catálogo' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_run FROM public.cabys_import_runs WHERE id = p_run_id AND status = 'running' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Importación no encontrada o ya terminada'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 1000 THEN RAISE EXCEPTION 'Lote inválido (máximo 1000 filas)'; END IF;
  FOR v_r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_code := v_r->>'code'; v_desc := btrim(coalesce(v_r->>'description', ''));
    v_raw := nullif(left(btrim(coalesce(v_r->>'tax_raw', '')), 40), '');
    v_cats := CASE WHEN jsonb_typeof(v_r->'categories') = 'array' THEN v_r->'categories' ELSE '[]'::jsonb END;
    BEGIN
      v_rate := nullif(v_r->>'tax_rate', '')::numeric;
    EXCEPTION WHEN others THEN v_rate := -1; END;
    IF v_code IS NULL OR v_code !~ '^[0-9]{13}$' OR v_desc = '' OR char_length(v_desc) > 1000 OR (v_rate IS NOT NULL AND (v_rate < 0 OR v_rate > 100)) THEN
      v_rej := v_rej + 1; CONTINUE;
    END IF;
    SELECT * INTO v_old FROM public.cabys_codes WHERE code = v_code;
    IF NOT FOUND THEN
      INSERT INTO public.cabys_codes (code, description, description_search, tax_rate, tax_raw, categories, category_1, category_2, filter_rule, source, version_id)
      VALUES (v_code, v_desc, '', v_rate, v_raw, v_cats, v_cats->>0, v_cats->>1, v_r->>'rule', 'admin_upload', v_run.version_id);
      v_ins := v_ins + 1;
    ELSIF v_old.description IS DISTINCT FROM v_desc OR v_old.tax_rate IS DISTINCT FROM v_rate OR v_old.tax_raw IS DISTINCT FROM v_raw
          OR v_old.categories IS DISTINCT FROM v_cats OR NOT v_old.active THEN
      UPDATE public.cabys_codes SET description = v_desc, tax_rate = v_rate, tax_raw = v_raw, categories = v_cats, category_1 = v_cats->>0,
        category_2 = v_cats->>1, filter_rule = coalesce(v_r->>'rule', filter_rule), version_id = v_run.version_id, active = true
      WHERE code = v_code;
      v_upd := v_upd + 1;
    ELSE
      UPDATE public.cabys_codes SET version_id = v_run.version_id WHERE code = v_code AND version_id IS DISTINCT FROM v_run.version_id;
      v_same := v_same + 1;
    END IF;
  END LOOP;
  UPDATE public.cabys_import_runs SET inserted_rows = inserted_rows + v_ins, updated_rows = updated_rows + v_upd,
    unchanged_rows = unchanged_rows + v_same, rejected_rows = rejected_rows + v_rej WHERE id = p_run_id;
  RETURN jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'unchanged', v_same, 'rejected', v_rej);
END $function$;
GRANT EXECUTE ON FUNCTION public.cabys_tarifa_code(numeric, text) TO authenticated, service_role;
