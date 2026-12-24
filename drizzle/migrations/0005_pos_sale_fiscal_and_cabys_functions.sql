DROP INDEX IF EXISTS public.invoice_items_invoice_idx;
DROP INDEX IF EXISTS public.products_category_id_idx;

ALTER TABLE public.emisor_config
  ALTER COLUMN provincia SET DEFAULT '',
  ALTER COLUMN canton SET DEFAULT '',
  ALTER COLUMN distrito SET DEFAULT '';

CREATE OR REPLACE FUNCTION public.emisor_config_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.emision_habilitada AND (coalesce(NEW.gti_num_cuenta, '') = '' OR coalesce(NEW.gti_usuario, '') = '') THEN
    RAISE EXCEPTION 'Complete la cuenta y el usuario de GTI antes de habilitar la emisión';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_emisor_config_guard BEFORE INSERT OR UPDATE ON public.emisor_config
FOR EACH ROW EXECUTE FUNCTION public.emisor_config_guard();

-- Product fiscal classification stamp
CREATE OR REPLACE FUNCTION public.products_fiscal_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN changed := true;
  ELSE changed := NEW.cabys_code IS DISTINCT FROM OLD.cabys_code OR NEW.tax_code IS DISTINCT FROM OLD.tax_code
    OR NEW.tax_rate_code IS DISTINCT FROM OLD.tax_rate_code OR NEW.gti_unit_code IS DISTINCT FROM OLD.gti_unit_code
    OR NEW.is_service IS DISTINCT FROM OLD.is_service OR NEW.tax_rate IS DISTINCT FROM OLD.tax_rate;
  END IF;
  IF changed THEN
    IF NEW.cabys_code IS NOT NULL AND NEW.tax_code IS NOT NULL AND NEW.tax_rate_code IS NOT NULL AND NEW.gti_unit_code IS NOT NULL THEN
      NEW.fiscal_confirmed_at := now();
      NEW.fiscal_confirmed_by := auth.uid();
    ELSE
      NEW.fiscal_confirmed_at := NULL;
      NEW.fiscal_confirmed_by := NULL;
    END IF;
  ELSE
    NEW.fiscal_confirmed_at := OLD.fiscal_confirmed_at;
    NEW.fiscal_confirmed_by := OLD.fiscal_confirmed_by;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_products_fiscal_stamp BEFORE INSERT OR UPDATE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.products_fiscal_stamp();

-- POS product list (no cost data)
DROP FUNCTION public.pos_products();
CREATE FUNCTION public.pos_products()
RETURNS TABLE (id uuid, code text, name text, price numeric, unit text, stock numeric, tax_rate numeric, fiscal_ready boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.auth_has_role('cashier') OR public.auth_has_role('admin')) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.id, p.code, p.name, p.price, p.unit, p.stock, p.tax_rate,
    (p.fiscal_confirmed_at IS NOT NULL AND p.cabys_code IS NOT NULL AND p.tax_rate_code IN (2, 3, 4, 8, 9, 10)
      AND p.gti_unit_code IS NOT NULL AND NOT p.is_service)
  FROM public.products p WHERE p.active ORDER BY p.name, p.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.pos_products() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pos_products() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.pos_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_p record; v_r record; v_s record; v_e record; v_missing text[] := '{}';
BEGIN
  IF NOT (public.auth_has_role('cashier') OR public.auth_has_role('admin')) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT supermarket_id, cash_register_id INTO v_p FROM public.profiles WHERE id = v_uid;
  SELECT id, name, gti_terminal, supermarket_id, active INTO v_r FROM public.cash_registers WHERE id = v_p.cash_register_id;
  SELECT id, name, gti_sucursal, codigo_actividad INTO v_s FROM public.supermarkets WHERE id = coalesce(v_r.supermarket_id, v_p.supermarket_id);
  SELECT emision_habilitada, gti_num_cuenta, gti_usuario INTO v_e FROM public.emisor_config LIMIT 1;
  IF v_r.id IS NULL OR NOT v_r.active THEN v_missing := v_missing || 'caja'; END IF;
  IF v_s.gti_sucursal IS NULL THEN v_missing := v_missing || 'sucursal'; END IF;
  IF v_s.codigo_actividad IS NULL THEN v_missing := v_missing || 'actividad'; END IF;
  IF coalesce(v_e.gti_num_cuenta, '') = '' OR coalesce(v_e.gti_usuario, '') = '' THEN v_missing := v_missing || 'configuracion'; END IF;
  RETURN jsonb_build_object(
    'supermarket_name', v_s.name, 'cash_register_id', v_r.id, 'cash_register_name', v_r.name,
    'emission_enabled', coalesce(v_e.emision_habilitada, false), 'missing', to_jsonb(v_missing));
END $$;
REVOKE EXECUTE ON FUNCTION public.pos_context() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pos_context() TO authenticated, service_role;

-- Atomic, idempotent sale
CREATE OR REPLACE FUNCTION public.pos_create_sale(
  p_request_id uuid, p_items jsonb, p_payments jsonb,
  p_document_type text DEFAULT 'TE', p_receptor jsonb DEFAULT NULL, p_cash_register_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_inv public.invoices;
  v_comp public.comprobantes_electronicos;
  v_item jsonb; v_pay jsonb; v_prod public.products;
  v_ids uuid[] := '{}'; v_pid uuid; v_qty numeric; v_pct numeric;
  v_gross numeric; v_disc numeric; v_net numeric; v_tax numeric;
  v_subtotal numeric := 0; v_disc_total numeric := 0; v_tax_total numeric := 0; v_total numeric;
  v_lines jsonb := '[]'::jsonb; v_lines_ready boolean := true; v_n integer := 0;
  v_reg record; v_sup record; v_em record; v_prof record; v_config_ready boolean; v_emision boolean;
  v_paid numeric := 0; v_methods text[] := '{}'; v_method text; v_amount numeric; v_received numeric; v_change numeric := 0;
  v_tipo smallint; v_ident text; v_nombre text; v_correo text;
  v_comp_id uuid; v_line jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  v_is_admin := public.auth_has_role('admin');
  IF NOT (v_is_admin OR public.auth_has_role('cashier')) THEN RAISE EXCEPTION 'No autorizado para cobrar' USING ERRCODE = '42501'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'Falta el identificador de la operación'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text, 42));
  SELECT * INTO v_inv FROM public.invoices WHERE client_request_id = p_request_id;
  IF FOUND THEN
    IF v_inv.cashier_id <> v_uid THEN RAISE EXCEPTION 'El identificador de la operación ya fue usado' USING ERRCODE = '42501'; END IF;
    SELECT * INTO v_comp FROM public.comprobantes_electronicos WHERE invoice_id = v_inv.id AND doc_type IN ('TE', 'FE');
    RETURN jsonb_build_object('invoice_id', v_inv.id, 'invoice_number', v_inv.invoice_number, 'subtotal', v_inv.subtotal,
      'discount_total', v_inv.discount_total, 'tax_total', v_inv.tax_total, 'total', v_inv.total,
      'comprobante_id', v_comp.id, 'duplicate', true,
      'change', (SELECT coalesce(sum(change), 0) FROM public.payment_details WHERE invoice_id = v_inv.id));
  END IF;

  IF p_document_type NOT IN ('TE', 'FE') THEN RAISE EXCEPTION 'Tipo de documento inválido'; END IF;
  IF p_document_type = 'FE' THEN
    v_tipo := (p_receptor->>'tipo_ident')::smallint;
    v_ident := btrim(coalesce(p_receptor->>'identificacion', ''));
    v_nombre := btrim(coalesce(p_receptor->>'nombre', ''));
    v_correo := nullif(btrim(coalesce(p_receptor->>'correo', '')), '');
    IF v_tipo IS NULL OR v_tipo NOT IN (1, 2) THEN RAISE EXCEPTION 'Seleccione el tipo de identificación del receptor'; END IF;
    IF (v_tipo = 1 AND v_ident !~ '^[0-9]{9}$') OR (v_tipo = 2 AND v_ident !~ '^[0-9]{10}$') THEN
      RAISE EXCEPTION 'La identificación del receptor no tiene el formato correcto (física 9 dígitos, jurídica 10)';
    END IF;
    IF char_length(v_nombre) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Indique el nombre del receptor'; END IF;
    IF v_correo IS NOT NULL AND (char_length(v_correo) > 160 OR v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
      RAISE EXCEPTION 'El correo del receptor no es válido';
    END IF;
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'La venta debe tener entre 1 y 200 líneas';
  END IF;
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_pid := (v_item->>'product_id')::uuid;
    IF v_pid = ANY (v_ids) THEN RAISE EXCEPTION 'Hay un producto repetido en la venta'; END IF;
    v_ids := v_ids || v_pid;
  END LOOP;
  PERFORM 1 FROM public.products WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_n := v_n + 1;
    v_pid := (v_item->>'product_id')::uuid;
    v_qty := round((v_item->>'quantity')::numeric, 3);
    v_pct := coalesce((v_item->>'discount_pct')::numeric, 0);
    SELECT * INTO v_prod FROM public.products WHERE id = v_pid AND active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Un producto de la venta ya no está disponible'; END IF;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Cantidad inválida para %', v_prod.name; END IF;
    IF v_qty > v_prod.stock THEN RAISE EXCEPTION 'Existencias insuficientes de % (disponible: %)', v_prod.name, v_prod.stock; END IF;
    IF v_pct < 0 OR v_pct > 100 THEN RAISE EXCEPTION 'Descuento inválido'; END IF;
    v_gross := round(v_qty * v_prod.price, 2);
    v_disc := round(v_gross * v_pct / 100, 2);
    v_net := v_gross - v_disc;
    v_tax := round(v_net * v_prod.tax_rate / 100, 2);
    v_subtotal := v_subtotal + v_gross; v_disc_total := v_disc_total + v_disc; v_tax_total := v_tax_total + v_tax;
    IF NOT (v_prod.fiscal_confirmed_at IS NOT NULL AND v_prod.cabys_code IS NOT NULL AND v_prod.tax_code IS NOT NULL
            AND v_prod.tax_rate_code IN (2, 3, 4, 8, 9, 10) AND v_prod.gti_unit_code IS NOT NULL AND NOT v_prod.is_service) THEN
      v_lines_ready := false;
    END IF;
    v_lines := v_lines || jsonb_build_object('n', v_n, 'product_id', v_prod.id, 'code', v_prod.code, 'name', v_prod.name,
      'unit', v_prod.unit, 'qty', v_qty, 'price', v_prod.price, 'pct', v_pct, 'gross', v_gross, 'disc', v_disc,
      'tax_rate', v_prod.tax_rate, 'tax', v_tax, 'total', v_net + v_tax, 'cabys', v_prod.cabys_code,
      'tax_code', v_prod.tax_code, 'tax_rate_code', v_prod.tax_rate_code, 'unit_code', v_prod.gti_unit_code, 'is_service', v_prod.is_service);
  END LOOP;
  v_total := v_subtotal - v_disc_total + v_tax_total;
  IF v_total <= 0 THEN RAISE EXCEPTION 'El total de la venta debe ser mayor que cero'; END IF;

  -- Register and branch
  SELECT supermarket_id, cash_register_id INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF p_cash_register_id IS NOT NULL AND p_cash_register_id IS DISTINCT FROM v_prof.cash_register_id AND NOT v_is_admin THEN
    RAISE EXCEPTION 'No puede cobrar en una caja que no tiene asignada' USING ERRCODE = '42501';
  END IF;
  SELECT id, supermarket_id, gti_terminal, active INTO v_reg FROM public.cash_registers
    WHERE id = coalesce(p_cash_register_id, v_prof.cash_register_id);
  IF v_reg.id IS NOT NULL AND NOT v_reg.active THEN RAISE EXCEPTION 'La caja está inactiva'; END IF;
  SELECT id, gti_sucursal, codigo_actividad INTO v_sup FROM public.supermarkets WHERE id = coalesce(v_reg.supermarket_id, v_prof.supermarket_id);
  SELECT emision_habilitada, gti_num_cuenta, gti_usuario INTO v_em FROM public.emisor_config LIMIT 1;
  v_emision := coalesce(v_em.emision_habilitada, false);
  v_config_ready := v_reg.id IS NOT NULL AND v_sup.gti_sucursal IS NOT NULL AND v_sup.codigo_actividad IS NOT NULL
    AND coalesce(v_em.gti_num_cuenta, '') <> '' AND coalesce(v_em.gti_usuario, '') <> '';
  IF v_emision AND NOT v_config_ready THEN
    RAISE EXCEPTION 'No se puede cobrar: falta configurar la caja, la sucursal o la actividad para la facturación electrónica';
  END IF;
  IF v_emision AND NOT v_lines_ready THEN
    RAISE EXCEPTION 'No se puede cobrar: hay productos sin clasificación fiscal (CABYS, tarifa o unidad) confirmada';
  END IF;

  -- Payments
  IF jsonb_typeof(p_payments) <> 'array' OR jsonb_array_length(p_payments) NOT BETWEEN 1 AND 8 THEN
    RAISE EXCEPTION 'Indique al menos un medio de pago';
  END IF;
  FOR v_pay IN SELECT * FROM jsonb_array_elements(p_payments) LOOP
    v_method := v_pay->>'method';
    v_amount := round((v_pay->>'amount')::numeric, 2);
    IF v_method IS NULL OR v_method NOT IN ('cash', 'card', 'check', 'transfer', 'third_party', 'sinpe', 'digital_platform') THEN
      RAISE EXCEPTION 'Medio de pago inválido';
    END IF;
    IF v_method = ANY (v_methods) THEN RAISE EXCEPTION 'Medio de pago repetido'; END IF;
    v_methods := v_methods || v_method;
    IF v_amount IS NULL OR v_amount <= 0 THEN RAISE EXCEPTION 'Monto de pago inválido'; END IF;
    IF v_method = 'cash' THEN
      v_received := round(coalesce((v_pay->>'received')::numeric, v_amount), 2);
      IF v_received < v_amount THEN RAISE EXCEPTION 'El efectivo recibido no cubre el monto en efectivo'; END IF;
      v_change := v_received - v_amount;
    END IF;
    v_paid := v_paid + v_amount;
  END LOOP;
  IF v_paid <> v_total THEN
    RAISE EXCEPTION 'Los pagos (%) no suman el total de la venta (%)', v_paid, v_total;
  END IF;

  INSERT INTO public.invoices (cashier_id, customer_name, customer_id_number, customer_email, subtotal, tax_total, discount_total,
    total, payment_method, status, client_request_id, supermarket_id, cash_register_id, document_type, receptor_tipo_ident)
  VALUES (v_uid, v_nombre, v_ident, v_correo, v_subtotal, v_tax_total, v_disc_total, v_total,
    CASE WHEN array_length(v_methods, 1) = 1 THEN v_methods[1] ELSE 'split' END, 'paid', p_request_id, v_sup.id, v_reg.id,
    p_document_type, v_tipo)
  RETURNING * INTO v_inv;

  FOR v_line IN SELECT * FROM jsonb_array_elements(v_lines) LOOP
    INSERT INTO public.invoice_items (invoice_id, product_id, product_code, product_name, unit, quantity, unit_price, discount,
      tax_rate, tax_amount, line_total, gross_amount, discount_amount, discount_code, discount_detail, cabys_code, tax_code,
      tax_rate_code, gti_unit_code, is_service, line_number)
    VALUES (v_inv.id, (v_line->>'product_id')::uuid, v_line->>'code', v_line->>'name', v_line->>'unit', (v_line->>'qty')::numeric,
      (v_line->>'price')::numeric, (v_line->>'pct')::numeric, (v_line->>'tax_rate')::numeric, (v_line->>'tax')::numeric,
      (v_line->>'total')::numeric, (v_line->>'gross')::numeric, (v_line->>'disc')::numeric,
      CASE WHEN (v_line->>'disc')::numeric > 0 THEN '06' END,
      CASE WHEN (v_line->>'disc')::numeric > 0 THEN 'Descuento promocional' END,
      v_line->>'cabys', (v_line->>'tax_code')::smallint, (v_line->>'tax_rate_code')::smallint, (v_line->>'unit_code')::smallint,
      (v_line->>'is_service')::boolean, (v_line->>'n')::integer);
  END LOOP;

  FOR v_pay IN SELECT * FROM jsonb_array_elements(p_payments) LOOP
    v_method := v_pay->>'method';
    v_amount := round((v_pay->>'amount')::numeric, 2);
    INSERT INTO public.payment_details (invoice_id, method, amount, received, change, reference, gti_code)
    VALUES (v_inv.id, v_method, v_amount,
      CASE WHEN v_method = 'cash' THEN round(coalesce((v_pay->>'received')::numeric, v_amount), 2) END,
      CASE WHEN v_method = 'cash' THEN v_change END,
      nullif(left(btrim(coalesce(v_pay->>'reference', '')), 60), ''),
      CASE v_method WHEN 'cash' THEN '1' WHEN 'card' THEN '2' WHEN 'check' THEN '3' WHEN 'transfer' THEN '4'
        WHEN 'third_party' THEN '5' WHEN 'sinpe' THEN '6' WHEN 'digital_platform' THEN '7' END);
  END LOOP;

  IF v_config_ready AND v_lines_ready THEN
    INSERT INTO public.comprobantes_electronicos (tipo_comprobante, doc_type, numero_factura_interno, invoice_id, supermarket_id,
      cash_register_id, cashier_id, created_by, receptor_tipo_id, receptor_identificacion, receptor_nombre, receptor_correo,
      subtotal, descuento_total, impuesto_total, total, status, gti_num_cuenta, gti_sucursal, gti_terminal, codigo_actividad)
    VALUES (CASE p_document_type WHEN 'TE' THEN 'tiquete' ELSE 'factura' END, p_document_type,
      'SRE-' || p_document_type || '-' || lpad(nextval('public.fiscal_internal_seq')::text, 10, '0'),
      v_inv.id, v_sup.id, v_reg.id, v_uid, v_uid, v_tipo::text, v_ident, v_nombre, v_correo,
      v_subtotal, v_disc_total, v_tax_total, v_total, 'PENDING', v_em.gti_num_cuenta, v_sup.gti_sucursal, v_reg.gti_terminal, v_sup.codigo_actividad)
    RETURNING id INTO v_comp_id;
    INSERT INTO public.comprobantes_logs (comprobante_id, accion, estado_resultado, mensaje, actor_id, status_after)
    VALUES (v_comp_id, 'CREATED', 'PENDING', 'Comprobante creado con la venta', v_uid, 'PENDING');
  END IF;

  RETURN jsonb_build_object('invoice_id', v_inv.id, 'invoice_number', v_inv.invoice_number, 'subtotal', v_subtotal,
    'discount_total', v_disc_total, 'tax_total', v_tax_total, 'total', v_total, 'change', v_change,
    'comprobante_id', v_comp_id, 'emission_enabled', v_emision, 'duplicate', false);
END $$;
REVOKE EXECUTE ON FUNCTION public.pos_create_sale(uuid, jsonb, jsonb, text, jsonb, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pos_create_sale(uuid, jsonb, jsonb, text, jsonb, uuid) TO authenticated, service_role;

-- Cashier receipts with a simple fiscal state
CREATE OR REPLACE FUNCTION public.pos_my_receipts(p_limit integer DEFAULT 20)
RETURNS TABLE (invoice_id uuid, invoice_number text, created_at timestamptz, total numeric, document_type text,
  invoice_status text, fiscal_state text, consecutivo text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.id, i.invoice_number, i.created_at, i.total, i.document_type, i.status,
    CASE WHEN c.id IS NULL THEN 'SIN_COMPROBANTE'
         WHEN c.status IN ('PENDING', 'PROCESSING') THEN 'EN_PROCESO'
         WHEN c.status IN ('ISSUED', 'ACCEPTED') THEN 'ENVIADO'
         WHEN c.status = 'UNKNOWN' THEN 'EN_REVISION'
         ELSE 'CON_ERROR' END,
    c.consecutivo_gti
  FROM public.invoices i
  LEFT JOIN public.comprobantes_electronicos c ON c.invoice_id = i.id AND c.doc_type IN ('TE', 'FE')
  WHERE i.cashier_id = auth.uid()
  ORDER BY i.created_at DESC, i.id DESC
  LIMIT least(greatest(coalesce(p_limit, 20), 1), 100)
$$;
REVOKE EXECUTE ON FUNCTION public.pos_my_receipts(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pos_my_receipts(integer) TO authenticated, service_role;

-- Exclusive claim before sending to GTI (server functions only)
CREATE OR REPLACE FUNCTION public.fiscal_claim(p_comprobante_id uuid, p_actor uuid)
RETURNS SETOF public.comprobantes_electronicos LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.comprobantes_electronicos
  SET status = 'PROCESSING', locked_at = now(), locked_by = p_actor, lock_token = gen_random_uuid(),
      intentos = intentos + 1, ultimo_intento_at = now()
  WHERE id = p_comprobante_id AND status = 'PENDING'
  RETURNING *
$$;
REVOKE EXECUTE ON FUNCTION public.fiscal_claim(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_claim(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_requeue(p_comprobante_id uuid, p_actor uuid, p_reason text, p_rebuild boolean)
RETURNS SETOF public.comprobantes_electronicos LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old text;
BEGIN
  IF char_length(btrim(coalesce(p_reason, ''))) < 10 THEN RAISE EXCEPTION 'Indique el motivo (mínimo 10 caracteres)'; END IF;
  SELECT status INTO v_old FROM public.comprobantes_electronicos WHERE id = p_comprobante_id FOR UPDATE;
  IF v_old IS NULL OR v_old NOT IN ('ERROR', 'UNKNOWN') THEN RAISE EXCEPTION 'Solo se puede reencolar un comprobante en ERROR o UNKNOWN'; END IF;
  PERFORM set_config('app.fiscal_requeue', 'on', true);
  UPDATE public.comprobantes_electronicos
  SET status = 'PENDING', locked_at = NULL, locked_by = NULL, lock_token = NULL, needs_admin_review = false,
      request_fiscal = CASE WHEN p_rebuild THEN NULL ELSE request_fiscal END,
      request_fiscal_at = CASE WHEN p_rebuild THEN NULL ELSE request_fiscal_at END
  WHERE id = p_comprobante_id;
  PERFORM set_config('app.fiscal_requeue', 'off', true);
  INSERT INTO public.comprobantes_logs (comprobante_id, accion, estado_resultado, mensaje, actor_id, status_before, status_after)
  VALUES (p_comprobante_id, 'REQUEUE', 'PENDING', btrim(p_reason), p_actor, v_old, 'PENDING');
  RETURN QUERY SELECT * FROM public.comprobantes_electronicos WHERE id = p_comprobante_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.fiscal_requeue(uuid, uuid, text, boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_requeue(uuid, uuid, text, boolean) TO service_role;

-- Credit note: admin only, full annulment of an issued FE
CREATE OR REPLACE FUNCTION public.pos_create_credit_note(p_original_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_o public.comprobantes_electronicos; v_nc public.comprobantes_electronicos;
  v_it record; v_prev numeric; v_id uuid;
BEGIN
  IF NOT public.auth_has_role('admin') THEN RAISE EXCEPTION 'Solo el administrador puede crear notas de crédito' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 5 AND 180 THEN RAISE EXCEPTION 'Indique el motivo (5 a 180 caracteres)'; END IF;
  SELECT * INTO v_o FROM public.comprobantes_electronicos WHERE id = p_original_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Comprobante no encontrado'; END IF;
  IF v_o.doc_type <> 'FE' THEN
    RAISE EXCEPTION 'Solo está habilitada la nota de crédito total sobre factura electrónica; sobre tiquete aún no está validada en pruebas';
  END IF;
  IF v_o.status NOT IN ('ISSUED', 'ACCEPTED') OR v_o.consecutivo_gti IS NULL THEN
    RAISE EXCEPTION 'El comprobante original debe estar emitido y tener consecutivo';
  END IF;
  SELECT * INTO v_nc FROM public.comprobantes_electronicos
    WHERE comprobante_original_id = p_original_id AND doc_type = 'NC' AND status NOT IN ('ERROR', 'REJECTED');
  IF FOUND THEN RETURN jsonb_build_object('comprobante_id', v_nc.id, 'duplicate', true); END IF;

  INSERT INTO public.comprobantes_electronicos (tipo_comprobante, doc_type, numero_factura_interno, invoice_id, supermarket_id,
    cash_register_id, cashier_id, created_by, receptor_tipo_id, receptor_identificacion, receptor_nombre, receptor_correo,
    subtotal, descuento_total, impuesto_total, total, status, gti_num_cuenta, gti_sucursal, gti_terminal, codigo_actividad,
    comprobante_original_id, referencia)
  VALUES ('nota_credito', 'NC', 'SRE-NC-' || lpad(nextval('public.fiscal_internal_seq')::text, 10, '0'), v_o.invoice_id,
    v_o.supermarket_id, v_o.cash_register_id, v_o.cashier_id, v_uid, v_o.receptor_tipo_id, v_o.receptor_identificacion,
    v_o.receptor_nombre, v_o.receptor_correo, v_o.subtotal, v_o.descuento_total, v_o.impuesto_total, v_o.total, 'PENDING',
    v_o.gti_num_cuenta, v_o.gti_sucursal, v_o.gti_terminal, v_o.codigo_actividad, v_o.id,
    jsonb_build_object('TipoDocRef', 1, 'NumeroRef', coalesce(v_o.clave_numerica, v_o.consecutivo_gti), 'AccionRef', 1,
      'RazonNota', btrim(p_reason),
      'FechaRef', to_char(coalesce(v_o.issued_at, v_o.created_at) AT TIME ZONE 'America/Costa_Rica', 'YYYY-MM-DD"T"HH24:MI:SS')))
  RETURNING id INTO v_id;

  FOR v_it IN SELECT product_id, quantity FROM public.invoice_items WHERE invoice_id = v_o.invoice_id AND product_id IS NOT NULL ORDER BY product_id LOOP
    SELECT stock INTO v_prev FROM public.products WHERE id = v_it.product_id FOR UPDATE;
    UPDATE public.products SET stock = stock + v_it.quantity WHERE id = v_it.product_id;
    INSERT INTO public.inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_id, reference_type, user_id, notes)
    VALUES (v_it.product_id, 'return', v_it.quantity, v_prev, v_prev + v_it.quantity, v_id, 'credit_note', v_uid, 'Devolución por nota de crédito');
  END LOOP;
  UPDATE public.invoices SET status = 'refunded' WHERE id = v_o.invoice_id;
  INSERT INTO public.comprobantes_logs (comprobante_id, accion, estado_resultado, mensaje, actor_id, status_after)
  VALUES (v_id, 'CREATED', 'PENDING', 'Nota de crédito total: ' || btrim(p_reason), v_uid, 'PENDING');
  RETURN jsonb_build_object('comprobante_id', v_id, 'duplicate', false);
END $$;
REVOKE EXECUTE ON FUNCTION public.pos_create_credit_note(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pos_create_credit_note(uuid, text) TO authenticated, service_role;

-- CABYS search and import
CREATE OR REPLACE FUNCTION public.cabys_normalize(_t text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT translate(lower(coalesce(_t, '')), 'áéíóúüñàèìòù', 'aeiouunaeiou')
$$;
CREATE OR REPLACE FUNCTION public.cabys_codes_prepare()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.description_search := public.cabys_normalize(NEW.description);
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_cabys_codes_prepare BEFORE INSERT OR UPDATE ON public.cabys_codes
FOR EACH ROW EXECUTE FUNCTION public.cabys_codes_prepare();

CREATE OR REPLACE FUNCTION public.cabys_search(p_query text, p_limit integer DEFAULT 20)
RETURNS TABLE (code text, description text, tax_rate numeric, category_1 text, category_2 text)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT c.code, c.description, c.tax_rate, c.category_1, c.category_2
  FROM public.cabys_codes c
  WHERE c.active AND char_length(btrim(coalesce(p_query, ''))) >= 2
    AND (c.code LIKE btrim(p_query) || '%' OR c.description_search LIKE '%' || public.cabys_normalize(btrim(p_query)) || '%')
  ORDER BY (c.code = btrim(p_query)) DESC, char_length(c.description), c.code
  LIMIT least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
REVOKE EXECUTE ON FUNCTION public.cabys_search(text, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cabys_search(text, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cabys_import_start(p_label text, p_valid_from date, p_source_url text, p_file_name text, p_rules jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_version uuid; v_run uuid;
BEGIN
  IF NOT public.auth_has_role('admin') THEN RAISE EXCEPTION 'Solo el administrador puede importar el catálogo' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(coalesce(p_label, ''))) NOT BETWEEN 3 AND 80 THEN RAISE EXCEPTION 'Indique la versión del catálogo'; END IF;
  INSERT INTO public.cabys_versions (label, valid_from, source, source_url, created_by)
  VALUES (btrim(p_label), p_valid_from, 'admin_upload', nullif(btrim(coalesce(p_source_url, '')), ''), auth.uid())
  ON CONFLICT (label) DO UPDATE SET valid_from = EXCLUDED.valid_from, source_url = EXCLUDED.source_url
  RETURNING id INTO v_version;
  INSERT INTO public.cabys_import_runs (version_id, source, file_name, rules, created_by)
  VALUES (v_version, 'admin_upload', left(p_file_name, 200), coalesce(p_rules, '{}'::jsonb), auth.uid())
  RETURNING id INTO v_run;
  RETURN v_run;
END $$;

CREATE OR REPLACE FUNCTION public.cabys_import_batch(p_run_id uuid, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_run public.cabys_import_runs; v_r jsonb; v_code text; v_desc text; v_rate numeric; v_cats jsonb;
  v_old public.cabys_codes; v_ins integer := 0; v_upd integer := 0; v_same integer := 0; v_rej integer := 0;
BEGIN
  IF NOT public.auth_has_role('admin') THEN RAISE EXCEPTION 'Solo el administrador puede importar el catálogo' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_run FROM public.cabys_import_runs WHERE id = p_run_id AND status = 'running' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Importación no encontrada o ya terminada'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 1000 THEN RAISE EXCEPTION 'Lote inválido (máximo 1000 filas)'; END IF;
  FOR v_r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_code := v_r->>'code'; v_desc := btrim(coalesce(v_r->>'description', ''));
    v_cats := CASE WHEN jsonb_typeof(v_r->'categories') = 'array' THEN v_r->'categories' ELSE '[]'::jsonb END;
    BEGIN
      v_rate := nullif(v_r->>'tax_rate', '')::numeric;
    EXCEPTION WHEN others THEN v_rate := -1; END;
    IF v_code IS NULL OR v_code !~ '^[0-9]{13}$' OR v_desc = '' OR char_length(v_desc) > 1000 OR (v_rate IS NOT NULL AND (v_rate < 0 OR v_rate > 100)) THEN
      v_rej := v_rej + 1; CONTINUE;
    END IF;
    SELECT * INTO v_old FROM public.cabys_codes WHERE code = v_code;
    IF NOT FOUND THEN
      INSERT INTO public.cabys_codes (code, description, description_search, tax_rate, categories, category_1, category_2, filter_rule, source, version_id)
      VALUES (v_code, v_desc, '', v_rate, v_cats, v_cats->>0, v_cats->>1, v_r->>'rule', 'admin_upload', v_run.version_id);
      v_ins := v_ins + 1;
    ELSIF v_old.description IS DISTINCT FROM v_desc OR v_old.tax_rate IS DISTINCT FROM v_rate OR v_old.categories IS DISTINCT FROM v_cats OR NOT v_old.active THEN
      UPDATE public.cabys_codes SET description = v_desc, tax_rate = v_rate, categories = v_cats, category_1 = v_cats->>0,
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
END $$;

CREATE OR REPLACE FUNCTION public.cabys_import_finish(p_run_id uuid, p_total_rows integer, p_matched_rows integer, p_errors jsonb, p_failed boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.auth_has_role('admin') THEN RAISE EXCEPTION 'Solo el administrador puede importar el catálogo' USING ERRCODE = '42501'; END IF;
  UPDATE public.cabys_import_runs SET total_rows = coalesce(p_total_rows, 0), matched_rows = coalesce(p_matched_rows, 0),
    errors = coalesce(p_errors, '[]'::jsonb), status = CASE WHEN p_failed THEN 'failed' ELSE 'completed' END, finished_at = now()
  WHERE id = p_run_id AND status = 'running';
END $$;
REVOKE EXECUTE ON FUNCTION public.cabys_import_start(text, date, text, text, jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.cabys_import_batch(uuid, jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.cabys_import_finish(uuid, integer, integer, jsonb, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cabys_import_start(text, date, text, text, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cabys_import_batch(uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cabys_import_finish(uuid, integer, integer, jsonb, boolean) TO authenticated, service_role;