-- Fiscal snapshot: immutable even after an ERROR (requeue reuses the same request).
CREATE OR REPLACE FUNCTION public.fiscal_requeue(p_comprobante_id uuid, p_actor uuid, p_reason text, p_rebuild boolean)
RETURNS SETOF public.comprobantes_electronicos LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old text; v_request jsonb;
BEGIN
  IF char_length(btrim(coalesce(p_reason, ''))) < 10 THEN RAISE EXCEPTION 'Indique el motivo (mínimo 10 caracteres)'; END IF;
  SELECT status, request_fiscal INTO v_old, v_request FROM public.comprobantes_electronicos WHERE id = p_comprobante_id FOR UPDATE;
  IF v_old IS NULL OR v_old NOT IN ('ERROR', 'UNKNOWN') THEN RAISE EXCEPTION 'Solo se puede reencolar un comprobante en ERROR o UNKNOWN'; END IF;
  IF p_rebuild AND v_request IS NOT NULL THEN RAISE EXCEPTION 'La solicitud fiscal ya está guardada y no se puede reemplazar'; END IF;
  IF v_old = 'UNKNOWN' AND NOT EXISTS (SELECT 1 FROM public.comprobantes_logs WHERE comprobante_id = p_comprobante_id AND accion = 'QUERY_DOC' AND estado_resultado = 'NOT_FOUND') THEN
    RAISE EXCEPTION 'Primero consulte el documento en GTI';
  END IF;
  PERFORM set_config('app.fiscal_requeue', 'on', true);
  UPDATE public.comprobantes_electronicos
  SET status = 'PENDING', locked_at = NULL, locked_by = NULL, lock_token = NULL, needs_admin_review = false
  WHERE id = p_comprobante_id;
  PERFORM set_config('app.fiscal_requeue', 'off', true);
  INSERT INTO public.comprobantes_logs (comprobante_id, accion, estado_resultado, mensaje, actor_id, status_before, status_after)
  VALUES (p_comprobante_id, 'REQUEUE', 'PENDING', btrim(p_reason), p_actor, v_old, 'PENDING');
  RETURN QUERY SELECT * FROM public.comprobantes_electronicos WHERE id = p_comprobante_id;
END $$;

-- Prevent second inventory return when a previous NC failed: reuse the first NC (even ERROR/REJECTED).
CREATE UNIQUE INDEX comprobantes_one_credit_note_per_original ON public.comprobantes_electronicos (comprobante_original_id) WHERE doc_type = 'NC';
CREATE OR REPLACE FUNCTION public.prevent_second_credit_note()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.doc_type = 'NC' AND EXISTS (SELECT 1 FROM public.comprobantes_electronicos WHERE comprobante_original_id = NEW.comprobante_original_id AND doc_type = 'NC') THEN
    RAISE EXCEPTION 'Ya existe una nota de crédito para este comprobante. Reencole la nota existente; no cree una segunda devolución.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_prevent_second_credit_note BEFORE INSERT ON public.comprobantes_electronicos FOR EACH ROW EXECUTE FUNCTION public.prevent_second_credit_note();

-- Protect profile/register consistency
CREATE OR REPLACE FUNCTION public.protect_profile_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (NEW.supermarket_id IS DISTINCT FROM OLD.supermarket_id OR NEW.cash_register_id IS DISTINCT FROM OLD.cash_register_id)
     AND auth.uid() IS NOT NULL AND NOT public.auth_has_role('admin') THEN
    RAISE EXCEPTION 'Solo el administrador puede cambiar la sucursal o caja asignada' USING ERRCODE = '42501';
  END IF;
  IF NEW.cash_register_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cash_registers WHERE id = NEW.cash_register_id AND supermarket_id = NEW.supermarket_id) THEN
    RAISE EXCEPTION 'La caja no pertenece al supermercado asignado';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.products_stock_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.auth_has_role('admin') AND NOT coalesce(current_setting('app.pos_stock', true), '') = 'on' THEN
    IF TG_OP = 'UPDATE' AND NEW.stock < OLD.stock THEN
      RAISE EXCEPTION 'Para quitar existencias solicite aprobación del administrador' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_products_stock_guard BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.products_stock_guard();

-- The sale trigger runs as the owner, but explicitly marks only its own stock update as trusted.
CREATE OR REPLACE FUNCTION public.handle_invoice_item_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE prev_stock numeric(12,3);
BEGIN
  IF NEW.product_id IS NOT NULL THEN
    SELECT stock INTO prev_stock FROM public.products WHERE id = NEW.product_id FOR UPDATE;
    IF prev_stock < NEW.quantity THEN RAISE EXCEPTION 'Existencias insuficientes'; END IF;
    PERFORM set_config('app.pos_stock', 'on', true);
    UPDATE public.products SET stock = stock - NEW.quantity WHERE id = NEW.product_id;
    PERFORM set_config('app.pos_stock', 'off', true);
    INSERT INTO public.inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_id, reference_type, user_id, notes)
    VALUES (NEW.product_id, 'sale', -NEW.quantity, prev_stock, prev_stock - NEW.quantity, NEW.invoice_id, 'invoice', auth.uid(), 'Venta automática');
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.adjustment_review_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.status <> 'pending' THEN RAISE EXCEPTION 'El ajuste ya fue revisado y no se puede modificar'; END IF;
  IF NEW.product_id IS DISTINCT FROM OLD.product_id OR NEW.quantity IS DISTINCT FROM OLD.quantity OR NEW.adjustment_type IS DISTINCT FROM OLD.adjustment_type OR NEW.requested_by IS DISTINCT FROM OLD.requested_by THEN
    RAISE EXCEPTION 'La solicitud original no se puede modificar al revisar';
  END IF;
  IF NEW.status NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Seleccione aprobar o rechazar'; END IF;
  NEW.reviewed_by := auth.uid(); NEW.reviewed_at := now();
  IF NEW.status = 'approved' AND NEW.adjustment_type = 'remove' THEN
    PERFORM 1 FROM public.products WHERE id = NEW.product_id AND stock >= NEW.quantity FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Existencias insuficientes para aprobar la salida'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER aaa_adjustment_review_guard BEFORE UPDATE ON public.inventory_adjustment_requests FOR EACH ROW EXECUTE FUNCTION public.adjustment_review_guard();

-- Reserve a GTI document consultation before leaving the server; serializes checks, counts attempts.
CREATE OR REPLACE FUNCTION public.fiscal_query_claim(p_comprobante_id uuid, p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_comprobante_id::text, 77));
  SELECT count(*) INTO v_count FROM public.comprobantes_logs
    WHERE comprobante_id = p_comprobante_id AND accion = 'QUERY_DOC_REQUEST' AND created_at > now() - interval '10 minutes';
  IF v_count >= 5 THEN RAISE EXCEPTION 'Límite de GTI: 5 consultas por comprobante cada 10 minutos'; END IF;
  INSERT INTO public.comprobantes_logs (comprobante_id, accion, actor_id, started_at, mensaje)
  VALUES (p_comprobante_id, 'QUERY_DOC_REQUEST', p_actor, now(), 'Consulta reservada antes de contactar GTI') RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.fiscal_query_claim(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_query_claim(uuid, uuid) TO service_role;

-- Server-calculated cash cut amounts
CREATE OR REPLACE FUNCTION public.cash_cut_calculate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_since timestamptz; v_cash numeric; v_card numeric; v_total numeric; v_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.auth_has_role('admin') OR (public.auth_has_role('cashier') AND NEW.cashier_id = auth.uid())) THEN
    RAISE EXCEPTION 'No autorizado para generar el corte' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.cashier_id::text, 88));
  SELECT coalesce(max(closed_at), date_trunc('day', now() AT TIME ZONE 'America/Costa_Rica') AT TIME ZONE 'America/Costa_Rica') INTO v_since
    FROM public.cash_cuts WHERE cashier_id = NEW.cashier_id;
  SELECT coalesce(sum(total), 0), count(*) INTO v_total, v_count FROM public.invoices
    WHERE cashier_id = NEW.cashier_id AND status = 'paid' AND created_at >= v_since AND created_at <= now();
  SELECT coalesce(sum(p.amount) FILTER (WHERE p.method = 'cash'), 0), coalesce(sum(p.amount) FILTER (WHERE p.method = 'card'), 0)
    INTO v_cash, v_card FROM public.payment_details p JOIN public.invoices i ON i.id = p.invoice_id
    WHERE i.cashier_id = NEW.cashier_id AND i.status = 'paid' AND i.created_at >= v_since AND i.created_at <= now();
  IF NEW.counted_cash < 0 THEN RAISE EXCEPTION 'El efectivo contado no puede ser negativo'; END IF;
  NEW.opened_at := v_since; NEW.closed_at := now(); NEW.system_cash := v_cash; NEW.system_card := v_card;
  NEW.system_total := v_total; NEW.invoice_count := v_count; NEW.difference := NEW.counted_cash - v_cash;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_cash_cut_calculate BEFORE INSERT ON public.cash_cuts FOR EACH ROW EXECUTE FUNCTION public.cash_cut_calculate();

-- Reports aggregate all visible rows, not the first 1000 rows.
CREATE OR REPLACE FUNCTION public.pos_report_summary(p_since timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
 SELECT jsonb_build_object(
  'by_day', coalesce((SELECT jsonb_agg(x ORDER BY x.name) FROM (
    SELECT to_char(i.created_at AT TIME ZONE 'America/Costa_Rica','YYYY-MM-DD') name, sum(i.total) ventas, count(*) facturas
    FROM public.invoices i WHERE i.status = 'paid' AND i.created_at >= p_since GROUP BY 1) x),'[]'::jsonb),
  'top_products', coalesce((SELECT jsonb_agg(x) FROM (
    SELECT it.product_name name, sum(it.quantity) sold, sum(it.line_total) revenue FROM public.invoice_items it
    JOIN public.invoices i ON i.id = it.invoice_id WHERE i.status='paid' AND i.created_at >= p_since
    GROUP BY 1 ORDER BY 3 DESC LIMIT 10) x),'[]'::jsonb),
  'by_category', coalesce((SELECT jsonb_agg(x) FROM (
    SELECT coalesce(p.category,'Otros') name, sum(it.line_total) value FROM public.invoice_items it JOIN public.invoices i ON i.id=it.invoice_id
    LEFT JOIN public.products p ON p.id=it.product_id WHERE i.status='paid' AND i.created_at >= p_since GROUP BY 1) x),'[]'::jsonb),
  'by_cashier', coalesce((SELECT jsonb_agg(x) FROM (
    SELECT coalesce(p.full_name,'Usuario') name, sum(i.total) total, count(*) count FROM public.invoices i LEFT JOIN public.profiles p ON p.id=i.cashier_id
    WHERE i.status='paid' AND i.created_at >= p_since GROUP BY p.id,p.full_name) x),'[]'::jsonb)
 );
$$;
REVOKE EXECUTE ON FUNCTION public.pos_report_summary(timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pos_report_summary(timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.pos_dashboard_summary()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
 WITH times AS (SELECT date_trunc('day', now() AT TIME ZONE 'America/Costa_Rica') AT TIME ZONE 'America/Costa_Rica' today)
 SELECT jsonb_build_object(
 'todaySales', (SELECT coalesce(sum(total),0) FROM public.invoices, times WHERE status='paid' AND created_at >= times.today),
 'todayInvoices', (SELECT count(*) FROM public.invoices, times WHERE status='paid' AND created_at >= times.today),
 'todayItems', (SELECT coalesce(sum(it.quantity),0) FROM public.invoice_items it JOIN public.invoices i ON i.id=it.invoice_id, times WHERE i.status='paid' AND i.created_at>=times.today),
 'lowStock', (SELECT count(*) FROM public.products WHERE active AND stock<=min_stock),
 'weekly', coalesce((SELECT jsonb_agg(x ORDER BY x.name) FROM (SELECT to_char(created_at AT TIME ZONE 'America/Costa_Rica','YYYY-MM-DD') name, sum(total) ventas FROM public.invoices,times WHERE status='paid' AND created_at>=times.today-interval '6 days' GROUP BY 1) x),'[]'::jsonb));
$$;
REVOKE EXECUTE ON FUNCTION public.pos_dashboard_summary() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pos_dashboard_summary() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.accounting_summary()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
 SELECT jsonb_build_object(
 'stats',jsonb_build_object(
  'total',(SELECT count(*) FROM public.comprobantes_electronicos),
  'aceptados',(SELECT count(*) FROM public.comprobantes_electronicos WHERE status='ACCEPTED'),
  'pendientes',(SELECT count(*) FROM public.comprobantes_electronicos WHERE status IN ('PENDING','PROCESSING','ISSUED','UNKNOWN')),
  'rechazados',(SELECT count(*) FROM public.comprobantes_electronicos WHERE status IN ('REJECTED','ERROR')),
  'totalFacturado',(SELECT coalesce(sum(total) FILTER(WHERE status IN ('ISSUED','ACCEPTED') AND doc_type IN ('TE','FE')),0)-coalesce(sum(total) FILTER(WHERE status IN ('ISSUED','ACCEPTED') AND doc_type='NC'),0) FROM public.comprobantes_electronicos)),
 'sales',jsonb_build_object('total',(SELECT coalesce(sum(total),0) FROM public.invoices WHERE status='paid'),
  'today',(SELECT coalesce(sum(total),0) FROM public.invoices WHERE status='paid' AND created_at>=(date_trunc('day',now() AT TIME ZONE 'America/Costa_Rica') AT TIME ZONE 'America/Costa_Rica'))));
$$;
REVOKE EXECUTE ON FUNCTION public.accounting_summary() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.accounting_summary() TO authenticated, service_role;