-- Allow an incomplete register: the GTI terminal stays empty until GTI confirms it. Emission fails closed without it.
ALTER TABLE public.cash_registers ALTER COLUMN gti_terminal DROP NOT NULL;

-- Isolated integration-test documents: no sale, no stock movement.
ALTER TABLE public.comprobantes_electronicos
  ADD COLUMN is_integration_test boolean NOT NULL DEFAULT false,
  ADD COLUMN fiscal_input jsonb;
COMMENT ON COLUMN public.comprobantes_electronicos.is_integration_test IS 'Admin integration test sent from "Prueba GTI": not linked to a sale and never moves stock';
COMMENT ON COLUMN public.comprobantes_electronicos.fiscal_input IS 'Immutable line/payment snapshot used to build the GTI request when there is no invoice';
ALTER TABLE public.comprobantes_electronicos
  ADD CONSTRAINT comprobantes_test_has_input CHECK (NOT is_integration_test OR (fiscal_input IS NOT NULL AND invoice_id IS NULL));
-- At most one unresolved integration test at a time: no blind duplicates.
CREATE UNIQUE INDEX comprobantes_one_open_integration_test ON public.comprobantes_electronicos ((true))
  WHERE is_integration_test AND status IN ('PENDING', 'PROCESSING', 'UNKNOWN');

CREATE OR REPLACE FUNCTION public.comprobantes_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE requeue boolean := coalesce(current_setting('app.fiscal_requeue', true), '') = 'on';
BEGIN
  IF NEW.numero_factura_interno IS DISTINCT FROM OLD.numero_factura_interno
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.doc_type IS DISTINCT FROM OLD.doc_type
     OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
     OR NEW.is_integration_test IS DISTINCT FROM OLD.is_integration_test
     OR NEW.fiscal_input IS DISTINCT FROM OLD.fiscal_input
     OR NEW.comprobante_original_id IS DISTINCT FROM OLD.comprobante_original_id THEN
    RAISE EXCEPTION 'La identidad del comprobante no se puede modificar';
  END IF;
  IF OLD.request_fiscal IS NOT NULL AND NEW.request_fiscal IS DISTINCT FROM OLD.request_fiscal AND NOT requeue THEN
    RAISE EXCEPTION 'La solicitud fiscal es inmutable';
  END IF;
  IF OLD.consecutivo_gti IS NOT NULL AND NEW.consecutivo_gti IS DISTINCT FROM OLD.consecutivo_gti THEN
    RAISE EXCEPTION 'El consecutivo asignado por GTI no se puede modificar';
  END IF;
  IF OLD.clave_numerica IS NOT NULL AND NEW.clave_numerica IS DISTINCT FROM OLD.clave_numerica THEN
    RAISE EXCEPTION 'La clave numérica no se puede modificar';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'PENDING' AND NEW.status = 'PROCESSING')
      OR (OLD.status = 'PROCESSING' AND NEW.status IN ('ISSUED', 'UNKNOWN', 'ERROR', 'PENDING'))
      OR (OLD.status = 'UNKNOWN' AND NEW.status IN ('ISSUED', 'ERROR'))
      OR (OLD.status = 'ISSUED' AND NEW.status IN ('ACCEPTED', 'REJECTED'))
      OR (OLD.status IN ('ERROR', 'UNKNOWN') AND NEW.status = 'PENDING' AND requeue)
    ) THEN
      RAISE EXCEPTION 'Transición de estado no permitida: % -> %', OLD.status, NEW.status;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.prevent_second_credit_note()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.doc_type = 'NC' AND EXISTS (SELECT 1 FROM public.comprobantes_electronicos WHERE id = NEW.comprobante_original_id AND is_integration_test) THEN
    RAISE EXCEPTION 'Las pruebas de integración no admiten nota de crédito desde la app';
  END IF;
  IF NEW.doc_type = 'NC' AND EXISTS (SELECT 1 FROM public.comprobantes_electronicos WHERE comprobante_original_id = NEW.comprobante_original_id AND doc_type = 'NC') THEN
    RAISE EXCEPTION 'Ya existe una nota de crédito para este comprobante. Reencole la nota existente; no cree una segunda devolución.';
  END IF;
  RETURN NEW;
END $$;

-- The emission switch can only be turned on with a complete, coherent setup.
CREATE OR REPLACE FUNCTION public.emisor_config_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.emision_habilitada THEN
    IF coalesce(NEW.gti_num_cuenta, '') = '' OR coalesce(NEW.gti_usuario, '') = '' THEN
      RAISE EXCEPTION 'Complete la cuenta y el usuario de GTI antes de habilitar la emisión';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.cash_registers r JOIN public.supermarkets s ON s.id = r.supermarket_id
                   WHERE r.active AND s.active AND r.gti_terminal IS NOT NULL AND s.gti_sucursal IS NOT NULL AND coalesce(s.codigo_actividad, '') <> '') THEN
      RAISE EXCEPTION 'Antes de habilitar la emisión complete el número de sucursal GTI, el código de actividad y la terminal GTI de una caja activa';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.pos_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_p record; v_r record; v_s record; v_e record; v_missing text[] := '{}';
BEGIN
  IF NOT (public.auth_has_role('cashier') OR public.auth_has_role('admin')) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT supermarket_id, cash_register_id INTO v_p FROM public.profiles WHERE id = v_uid;
  SELECT id, name, gti_terminal, supermarket_id, active INTO v_r FROM public.cash_registers WHERE id = v_p.cash_register_id;
  SELECT id, name, gti_sucursal, codigo_actividad, active INTO v_s FROM public.supermarkets WHERE id = coalesce(v_r.supermarket_id, v_p.supermarket_id);
  SELECT emision_habilitada, gti_num_cuenta, gti_usuario INTO v_e FROM public.emisor_config LIMIT 1;
  IF v_r.id IS NULL OR NOT v_r.active OR (v_p.supermarket_id IS NOT NULL AND v_r.supermarket_id IS DISTINCT FROM v_p.supermarket_id) THEN
    v_missing := array_append(v_missing, 'caja');
  END IF;
  IF v_r.id IS NOT NULL AND v_r.gti_terminal IS NULL THEN v_missing := array_append(v_missing, 'terminal'); END IF;
  IF v_s.id IS NULL OR NOT v_s.active OR v_s.gti_sucursal IS NULL THEN v_missing := array_append(v_missing, 'sucursal'); END IF;
  IF coalesce(v_s.codigo_actividad, '') = '' THEN v_missing := array_append(v_missing, 'actividad'); END IF;
  IF coalesce(v_e.gti_num_cuenta, '') = '' OR coalesce(v_e.gti_usuario, '') = '' THEN v_missing := array_append(v_missing, 'configuracion'); END IF;
  RETURN jsonb_build_object('supermarket_name', v_s.name, 'cash_register_id', v_r.id, 'cash_register_name', v_r.name,
    'cash_register_active', coalesce(v_r.active, false),
    'emission_enabled', coalesce(v_e.emision_habilitada, false), 'missing', to_jsonb(v_missing));
END $$;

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

  -- Register and branch come from the caller's own profile; a cashier can never choose them.
  SELECT supermarket_id, cash_register_id INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT v_is_admin THEN
    IF p_cash_register_id IS NOT NULL AND p_cash_register_id IS DISTINCT FROM v_prof.cash_register_id THEN
      RAISE EXCEPTION 'No puede cobrar en una caja que no tiene asignada' USING ERRCODE = '42501';
    END IF;
    IF v_prof.cash_register_id IS NULL THEN
      RAISE EXCEPTION 'No tiene una caja asignada. Pida al administrador que le asigne una.' USING ERRCODE = '42501';
    END IF;
  END IF;
  SELECT id, supermarket_id, gti_terminal, active INTO v_reg FROM public.cash_registers
    WHERE id = CASE WHEN v_is_admin THEN coalesce(p_cash_register_id, v_prof.cash_register_id) ELSE v_prof.cash_register_id END;
  IF v_is_admin AND p_cash_register_id IS NOT NULL AND v_reg.id IS NULL THEN RAISE EXCEPTION 'La caja indicada no existe'; END IF;
  IF v_reg.id IS NOT NULL AND NOT v_reg.active THEN RAISE EXCEPTION 'La caja está inactiva'; END IF;
  IF NOT v_is_admin AND v_reg.supermarket_id IS DISTINCT FROM v_prof.supermarket_id THEN
    RAISE EXCEPTION 'La caja asignada no pertenece a su sucursal. Avise al administrador.' USING ERRCODE = '42501';
  END IF;
  SELECT id, gti_sucursal, codigo_actividad, active INTO v_sup FROM public.supermarkets WHERE id = coalesce(v_reg.supermarket_id, v_prof.supermarket_id);
  IF v_sup.id IS NOT NULL AND NOT v_sup.active THEN RAISE EXCEPTION 'La sucursal está inactiva'; END IF;
  SELECT emision_habilitada, gti_num_cuenta, gti_usuario INTO v_em FROM public.emisor_config LIMIT 1;
  v_emision := coalesce(v_em.emision_habilitada, false);
  v_config_ready := v_reg.id IS NOT NULL AND v_reg.gti_terminal IS NOT NULL AND v_sup.gti_sucursal IS NOT NULL
    AND coalesce(v_sup.codigo_actividad, '') <> ''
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

CREATE OR REPLACE FUNCTION public.accounting_summary()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
 SELECT jsonb_build_object(
 'stats',jsonb_build_object(
  'total',(SELECT count(*) FROM public.comprobantes_electronicos WHERE NOT is_integration_test),
  'aceptados',(SELECT count(*) FROM public.comprobantes_electronicos WHERE status='ACCEPTED' AND NOT is_integration_test),
  'pendientes',(SELECT count(*) FROM public.comprobantes_electronicos WHERE status IN ('PENDING','PROCESSING','ISSUED','UNKNOWN') AND NOT is_integration_test),
  'rechazados',(SELECT count(*) FROM public.comprobantes_electronicos WHERE status IN ('REJECTED','ERROR') AND NOT is_integration_test),
  'totalFacturado',(SELECT coalesce(sum(total) FILTER(WHERE status IN ('ISSUED','ACCEPTED') AND doc_type IN ('TE','FE')),0)-coalesce(sum(total) FILTER(WHERE status IN ('ISSUED','ACCEPTED') AND doc_type='NC'),0) FROM public.comprobantes_electronicos WHERE NOT is_integration_test)),
 'sales',jsonb_build_object('total',(SELECT coalesce(sum(total),0) FROM public.invoices WHERE status='paid'),
  'today',(SELECT coalesce(sum(total),0) FROM public.invoices WHERE status='paid' AND created_at>=(date_trunc('day',now() AT TIME ZONE 'America/Costa_Rica') AT TIME ZONE 'America/Costa_Rica'))));
$$;

-- Creates one isolated integration-test document. Called only by the gti-test server function after it verified an admin session.
CREATE OR REPLACE FUNCTION public.gti_test_create(p_request_id uuid, p_actor uuid, p_cash_register_id uuid, p_document_type text, p_items jsonb, p_receptor jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_comp public.comprobantes_electronicos; v_reg record; v_sup record; v_em record; v_item jsonb; v_prod public.products;
  v_ids uuid[] := '{}'; v_pid uuid; v_qty numeric; v_gross numeric; v_tax numeric;
  v_subtotal numeric := 0; v_tax_total numeric := 0; v_total numeric; v_lines jsonb := '[]'::jsonb;
  v_tipo smallint; v_ident text; v_nombre text; v_id uuid; v_open text;
BEGIN
  IF p_actor IS NULL OR NOT public.has_role(p_actor, 'admin') THEN
    RAISE EXCEPTION 'Solo el administrador puede crear una prueba de integración' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'Falta el identificador de la operación'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('gti_integration_test', 91));
  SELECT * INTO v_comp FROM public.comprobantes_electronicos WHERE idempotency_key = p_request_id;
  IF FOUND THEN
    IF NOT v_comp.is_integration_test THEN RAISE EXCEPTION 'El identificador de la operación ya fue usado'; END IF;
    RETURN jsonb_build_object('comprobante_id', v_comp.id, 'numero', v_comp.numero_factura_interno, 'total', v_comp.total, 'duplicate', true);
  END IF;
  SELECT numero_factura_interno INTO v_open FROM public.comprobantes_electronicos
    WHERE is_integration_test AND status IN ('PENDING', 'PROCESSING', 'UNKNOWN') LIMIT 1;
  IF v_open IS NOT NULL THEN
    RAISE EXCEPTION 'Ya hay una prueba sin resolver (%). Resuélvala en Facturación electrónica antes de crear otra.', v_open;
  END IF;

  IF p_document_type NOT IN ('TE', 'FE') THEN RAISE EXCEPTION 'Tipo de documento inválido'; END IF;
  IF p_document_type = 'FE' THEN
    v_tipo := (p_receptor->>'tipo_ident')::smallint;
    v_ident := btrim(coalesce(p_receptor->>'identificacion', ''));
    v_nombre := btrim(coalesce(p_receptor->>'nombre', ''));
    IF v_tipo IS NULL OR v_tipo NOT IN (1, 2) THEN RAISE EXCEPTION 'Seleccione el tipo de identificación del receptor'; END IF;
    IF (v_tipo = 1 AND v_ident !~ '^[0-9]{9}$') OR (v_tipo = 2 AND v_ident !~ '^[0-9]{10}$') THEN
      RAISE EXCEPTION 'La identificación del receptor no tiene el formato correcto (física 9 dígitos, jurídica 10)';
    END IF;
    IF char_length(v_nombre) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Indique el nombre del receptor'; END IF;
  END IF;

  SELECT id, supermarket_id, gti_terminal, active INTO v_reg FROM public.cash_registers WHERE id = p_cash_register_id;
  IF v_reg.id IS NULL OR NOT v_reg.active THEN RAISE EXCEPTION 'Seleccione una caja activa'; END IF;
  IF v_reg.gti_terminal IS NULL THEN RAISE EXCEPTION 'Falta la terminal GTI de la caja'; END IF;
  SELECT id, gti_sucursal, codigo_actividad, active INTO v_sup FROM public.supermarkets WHERE id = v_reg.supermarket_id;
  IF NOT v_sup.active THEN RAISE EXCEPTION 'La sucursal está inactiva'; END IF;
  IF v_sup.gti_sucursal IS NULL THEN RAISE EXCEPTION 'Falta el número de sucursal GTI'; END IF;
  IF coalesce(v_sup.codigo_actividad, '') = '' THEN RAISE EXCEPTION 'Falta el código de actividad económica'; END IF;
  SELECT gti_num_cuenta, gti_usuario, ambiente INTO v_em FROM public.emisor_config LIMIT 1;
  IF coalesce(v_em.gti_num_cuenta, '') = '' OR coalesce(v_em.gti_usuario, '') = '' THEN RAISE EXCEPTION 'Falta la cuenta o el usuario de GTI'; END IF;
  IF v_em.ambiente <> 'sandbox' THEN RAISE EXCEPTION 'Solo se permite el ambiente de pruebas'; END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'La prueba debe tener entre 1 y 20 líneas';
  END IF;
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_pid := (v_item->>'product_id')::uuid;
    IF v_pid = ANY (v_ids) THEN RAISE EXCEPTION 'Hay un producto repetido en la prueba'; END IF;
    v_ids := v_ids || v_pid;
    v_qty := round((v_item->>'quantity')::numeric, 3);
    SELECT * INTO v_prod FROM public.products WHERE id = v_pid AND active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Un producto de la prueba no está disponible'; END IF;
    IF v_qty IS NULL OR v_qty <= 0 OR v_qty > 999 THEN RAISE EXCEPTION 'Cantidad inválida para %', v_prod.name; END IF;
    IF NOT (v_prod.fiscal_confirmed_at IS NOT NULL AND v_prod.cabys_code IS NOT NULL AND v_prod.tax_code IS NOT NULL
            AND v_prod.tax_rate_code IN (2, 3, 4, 8, 9, 10) AND v_prod.gti_unit_code IS NOT NULL AND NOT v_prod.is_service) THEN
      RAISE EXCEPTION 'El producto % no tiene clasificación fiscal confirmada', v_prod.name;
    END IF;
    v_gross := round(v_qty * v_prod.price, 2);
    v_tax := round(v_gross * v_prod.tax_rate / 100, 2);
    v_subtotal := v_subtotal + v_gross; v_tax_total := v_tax_total + v_tax;
    v_lines := v_lines || jsonb_build_object('cabys', v_prod.cabys_code, 'description', v_prod.name, 'quantity', v_qty::text,
      'unitPrice', v_prod.price::text, 'discountAmount', '0', 'taxCode', v_prod.tax_code, 'taxRateCode', v_prod.tax_rate_code,
      'taxPercent', v_prod.tax_rate::text, 'unitCode', v_prod.gti_unit_code, 'isService', false, 'productCode', v_prod.code);
  END LOOP;
  v_total := v_subtotal + v_tax_total;
  IF v_total <= 0 THEN RAISE EXCEPTION 'El total de la prueba debe ser mayor que cero'; END IF;

  INSERT INTO public.comprobantes_electronicos (tipo_comprobante, doc_type, numero_factura_interno, invoice_id, supermarket_id,
    cash_register_id, cashier_id, created_by, receptor_tipo_id, receptor_identificacion, receptor_nombre,
    subtotal, descuento_total, impuesto_total, total, status, gti_num_cuenta, gti_sucursal, gti_terminal, codigo_actividad,
    idempotency_key, is_integration_test, fiscal_input)
  VALUES (CASE p_document_type WHEN 'TE' THEN 'tiquete' ELSE 'factura' END, p_document_type,
    'SRE-PRB-' || p_document_type || '-' || lpad(nextval('public.fiscal_internal_seq')::text, 10, '0'),
    NULL, v_sup.id, v_reg.id, p_actor, p_actor, v_tipo::text, v_ident, v_nombre,
    v_subtotal, 0, v_tax_total, v_total, 'PENDING', v_em.gti_num_cuenta, v_sup.gti_sucursal, v_reg.gti_terminal, v_sup.codigo_actividad,
    p_request_id, true, jsonb_build_object('lines', v_lines, 'payments', jsonb_build_array(jsonb_build_object('gtiCode', '1', 'amount', v_total::text))))
  RETURNING id INTO v_id;
  INSERT INTO public.comprobantes_logs (comprobante_id, accion, estado_resultado, mensaje, actor_id, status_after)
  VALUES (v_id, 'CREATED', 'PENDING', 'Prueba de integración confirmada por el administrador: comprobante aislado, sin venta ni movimiento de inventario', p_actor, 'PENDING');
  RETURN jsonb_build_object('comprobante_id', v_id, 'total', v_total, 'duplicate', false);
END $$;
REVOKE EXECUTE ON FUNCTION public.gti_test_create(uuid, uuid, uuid, text, jsonb, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gti_test_create(uuid, uuid, uuid, text, jsonb, jsonb) TO service_role;
