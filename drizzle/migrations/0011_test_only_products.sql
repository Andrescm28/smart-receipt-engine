-- Test-only products: usable in the admin GTI integration test, never sellable and hidden from the POS.
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.products.is_test IS 'Producto solo para pruebas de integración GTI: oculto en caja y no vendible.';

CREATE OR REPLACE FUNCTION public.invoice_items_block_test_product()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.product_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.products WHERE id = NEW.product_id AND is_test) THEN
    RAISE EXCEPTION 'El producto % es solo para pruebas de integración y no se puede vender', NEW.product_name;
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.invoice_items_block_test_product() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_invoice_items_block_test_product ON public.invoice_items;
CREATE TRIGGER trg_invoice_items_block_test_product BEFORE INSERT ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.invoice_items_block_test_product();

CREATE OR REPLACE FUNCTION public.products_test_flag_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.auth_has_role('admin')
     AND ((TG_OP = 'INSERT' AND NEW.is_test) OR (TG_OP = 'UPDATE' AND NEW.is_test IS DISTINCT FROM OLD.is_test)) THEN
    RAISE EXCEPTION 'Solo el administrador puede marcar o desmarcar un producto de prueba' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.products_test_flag_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_products_test_flag_guard ON public.products;
CREATE TRIGGER trg_products_test_flag_guard BEFORE INSERT OR UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.products_test_flag_guard();

CREATE OR REPLACE FUNCTION public.pos_products()
 RETURNS TABLE(id uuid, code text, name text, price numeric, unit text, stock numeric, tax_rate numeric, fiscal_ready boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.auth_has_role('cashier') OR public.auth_has_role('admin')) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.id, p.code, p.name, p.price, p.unit, p.stock, p.tax_rate,
    (p.fiscal_confirmed_at IS NOT NULL AND p.cabys_code IS NOT NULL AND p.tax_rate_code IN (2, 3, 4, 8, 9, 10)
      AND p.gti_unit_code IS NOT NULL AND NOT p.is_service)
  FROM public.products p WHERE p.active AND NOT p.is_test ORDER BY p.name, p.id;
END $function$;

CREATE OR REPLACE FUNCTION public.pos_dashboard_summary()
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
 WITH times AS (SELECT date_trunc('day', now() AT TIME ZONE 'America/Costa_Rica') AT TIME ZONE 'America/Costa_Rica' today)
 SELECT jsonb_build_object(
 'todaySales', (SELECT coalesce(sum(total),0) FROM public.invoices, times WHERE status='paid' AND created_at >= times.today),
 'todayInvoices', (SELECT count(*) FROM public.invoices, times WHERE status='paid' AND created_at >= times.today),
 'todayItems', (SELECT coalesce(sum(it.quantity),0) FROM public.invoice_items it JOIN public.invoices i ON i.id=it.invoice_id, times WHERE i.status='paid' AND i.created_at>=times.today),
 'lowStock', (SELECT count(*) FROM public.products WHERE active AND NOT is_test AND stock<=min_stock),
 'weekly', coalesce((SELECT jsonb_agg(x ORDER BY x.name) FROM (SELECT to_char(created_at AT TIME ZONE 'America/Costa_Rica','YYYY-MM-DD') name, sum(total) ventas FROM public.invoices,times WHERE status='paid' AND created_at>=times.today-interval '6 days' GROUP BY 1) x),'[]'::jsonb));
$function$;