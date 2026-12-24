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
  IF v_r.id IS NULL OR NOT v_r.active THEN v_missing := array_append(v_missing, 'caja'); END IF;
  IF v_s.gti_sucursal IS NULL THEN v_missing := array_append(v_missing, 'sucursal'); END IF;
  IF v_s.codigo_actividad IS NULL THEN v_missing := array_append(v_missing, 'actividad'); END IF;
  IF coalesce(v_e.gti_num_cuenta, '') = '' OR coalesce(v_e.gti_usuario, '') = '' THEN v_missing := array_append(v_missing, 'configuracion'); END IF;
  RETURN jsonb_build_object('supermarket_name', v_s.name, 'cash_register_id', v_r.id, 'cash_register_name', v_r.name,
    'emission_enabled', coalesce(v_e.emision_habilitada, false), 'missing', to_jsonb(v_missing));
END $$;