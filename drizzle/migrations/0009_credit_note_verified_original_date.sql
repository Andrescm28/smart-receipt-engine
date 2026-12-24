ALTER TABLE public.comprobantes_electronicos ADD COLUMN original_emission_at timestamptz;
COMMENT ON COLUMN public.comprobantes_electronicos.original_emission_at IS 'Fiscal FechaEmision parsed from the signed original XML returned by GTI, not the local response time';
CREATE OR REPLACE FUNCTION public.pos_create_credit_note(p_original_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_o public.comprobantes_electronicos; v_nc public.comprobantes_electronicos;
  v_it record; v_prev numeric; v_id uuid;
BEGIN
  IF NOT public.auth_has_role('admin') THEN RAISE EXCEPTION 'Solo el administrador puede crear notas de crédito' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 5 AND 180 THEN RAISE EXCEPTION 'Indique el motivo (5 a 180 caracteres)'; END IF;
  SELECT * INTO v_o FROM public.comprobantes_electronicos WHERE id = p_original_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Comprobante no encontrado'; END IF;
  IF v_o.doc_type <> 'FE' THEN RAISE EXCEPTION 'Solo está habilitada la nota de crédito total sobre factura electrónica; sobre tiquete aún no está validada en pruebas'; END IF;
  IF v_o.status NOT IN ('ISSUED', 'ACCEPTED') OR v_o.consecutivo_gti IS NULL THEN
    RAISE EXCEPTION 'El comprobante original debe estar emitido y tener consecutivo';
  END IF;
  SELECT * INTO v_nc FROM public.comprobantes_electronicos WHERE comprobante_original_id = p_original_id AND doc_type = 'NC';
  IF FOUND THEN RETURN jsonb_build_object('comprobante_id', v_nc.id, 'duplicate', true); END IF;
  IF v_o.original_emission_at IS NULL THEN
    RAISE EXCEPTION 'Obtenga el XML firmado del original para confirmar su fecha real de emisión antes de crear la nota de crédito';
  END IF;
  INSERT INTO public.comprobantes_electronicos (tipo_comprobante, doc_type, numero_factura_interno, invoice_id, supermarket_id,
    cash_register_id, cashier_id, created_by, receptor_tipo_id, receptor_identificacion, receptor_nombre, receptor_correo,
    subtotal, descuento_total, impuesto_total, total, status, gti_num_cuenta, gti_sucursal, gti_terminal, codigo_actividad,
    comprobante_original_id, referencia)
  VALUES ('nota_credito', 'NC', 'SRE-NC-' || lpad(nextval('public.fiscal_internal_seq')::text, 10, '0'), v_o.invoice_id,
    v_o.supermarket_id, v_o.cash_register_id, v_o.cashier_id, v_uid, v_o.receptor_tipo_id, v_o.receptor_identificacion,
    v_o.receptor_nombre, v_o.receptor_correo, v_o.subtotal, v_o.descuento_total, v_o.impuesto_total, v_o.total, 'PENDING',
    v_o.gti_num_cuenta, v_o.gti_sucursal, v_o.gti_terminal, v_o.codigo_actividad, v_o.id,
    jsonb_build_object('TipoDocRef', 1, 'NumeroRef', coalesce(v_o.clave_numerica, v_o.consecutivo_gti), 'AccionRef', 1,
      'RazonNota', btrim(p_reason), 'FechaRef', to_char(v_o.original_emission_at AT TIME ZONE 'America/Costa_Rica', 'YYYY-MM-DD"T"HH24:MI:SS')))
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