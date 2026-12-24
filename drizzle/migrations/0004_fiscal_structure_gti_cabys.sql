CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- Branches and registers
ALTER TABLE public.supermarkets
  ADD COLUMN gti_sucursal integer CHECK (gti_sucursal IS NULL OR gti_sucursal BETWEEN 1 AND 999),
  ADD COLUMN codigo_actividad text CHECK (codigo_actividad IS NULL OR char_length(codigo_actividad) BETWEEN 1 AND 10);

CREATE TABLE public.cash_registers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supermarket_id uuid NOT NULL REFERENCES public.supermarkets(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  gti_terminal integer NOT NULL CHECK (gti_terminal BETWEEN 1 AND 99999),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supermarket_id, gti_terminal)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cash_registers TO authenticated;
GRANT ALL ON public.cash_registers TO service_role;
ALTER TABLE public.cash_registers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ADD COLUMN cash_register_id uuid REFERENCES public.cash_registers(id) ON DELETE SET NULL;
CREATE INDEX profiles_cash_register_id_idx ON public.profiles (cash_register_id);
CREATE INDEX IF NOT EXISTS profiles_supermarket_id_idx ON public.profiles (supermarket_id);

CREATE POLICY "Admins accountants or assigned staff read registers" ON public.cash_registers FOR SELECT TO authenticated
USING ((SELECT public.auth_has_role('admin')) OR (SELECT public.auth_has_role('accountant'))
  OR id IN (SELECT p.cash_register_id FROM public.profiles p WHERE p.id = (SELECT auth.uid())));
CREATE POLICY "Admins add registers" ON public.cash_registers FOR INSERT TO authenticated WITH CHECK ((SELECT public.auth_has_role('admin')));
CREATE POLICY "Admins update registers" ON public.cash_registers FOR UPDATE TO authenticated
USING ((SELECT public.auth_has_role('admin'))) WITH CHECK ((SELECT public.auth_has_role('admin')));
CREATE POLICY "Admins delete registers" ON public.cash_registers FOR DELETE TO authenticated USING ((SELECT public.auth_has_role('admin')));
CREATE TRIGGER cash_registers_updated_at BEFORE UPDATE ON public.cash_registers
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.protect_profile_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (NEW.supermarket_id IS DISTINCT FROM OLD.supermarket_id OR NEW.cash_register_id IS DISTINCT FROM OLD.cash_register_id)
     AND auth.uid() IS NOT NULL AND NOT public.auth_has_role('admin') THEN
    RAISE EXCEPTION 'Solo el administrador puede cambiar la sucursal o caja asignada' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

-- GTI configuration (single company, sandbox only)
ALTER TABLE public.emisor_config
  ADD COLUMN gti_num_cuenta text CHECK (gti_num_cuenta IS NULL OR gti_num_cuenta ~ '^[0-9]{1,12}$'),
  ADD COLUMN emision_habilitada boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT emisor_solo_sandbox CHECK (ambiente = 'sandbox');
CREATE UNIQUE INDEX emisor_config_singleton ON public.emisor_config ((true));
COMMENT ON COLUMN public.emisor_config.gti_api_url IS 'DEPRECATED: the GTI base URL is a fixed sandbox allowlist in server code';
COMMENT ON COLUMN public.emisor_config.certificado_cargado IS 'DEPRECATED: GTI signs documents; no certificate is handled by the app';
COMMENT ON COLUMN public.emisor_config.sucursal IS 'DEPRECATED: replaced by supermarkets.gti_sucursal';
COMMENT ON COLUMN public.emisor_config.terminal IS 'DEPRECATED: replaced by cash_registers.gti_terminal';
COMMENT ON COLUMN public.emisor_config.consecutivo_tiquete IS 'DEPRECATED: GTI assigns fiscal consecutives';
COMMENT ON COLUMN public.emisor_config.consecutivo_factura IS 'DEPRECATED: GTI assigns fiscal consecutives';
COMMENT ON COLUMN public.emisor_config.consecutivo_nota_credito IS 'DEPRECATED: GTI assigns fiscal consecutives';

-- CABYS catalogue
CREATE TABLE public.cabys_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL UNIQUE,
  valid_from date,
  source text NOT NULL,
  source_url text,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.cabys_codes (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{13}$'),
  description text NOT NULL,
  description_search text NOT NULL,
  tax_rate numeric(5,2) CHECK (tax_rate IS NULL OR tax_rate BETWEEN 0 AND 100),
  categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  category_1 text,
  category_2 text,
  filter_rule text,
  source text NOT NULL CHECK (source IN ('bccr_xlsx', 'admin_upload', 'hacienda_api')),
  added_manually boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  version_id uuid REFERENCES public.cabys_versions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cabys_codes_search_trgm ON public.cabys_codes USING gin (description_search extensions.gin_trgm_ops);
CREATE INDEX cabys_codes_version_idx ON public.cabys_codes (version_id);
CREATE TABLE public.cabys_import_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid REFERENCES public.cabys_versions(id) ON DELETE SET NULL,
  source text NOT NULL,
  file_name text,
  total_rows integer NOT NULL DEFAULT 0,
  matched_rows integer NOT NULL DEFAULT 0,
  inserted_rows integer NOT NULL DEFAULT 0,
  updated_rows integer NOT NULL DEFAULT 0,
  unchanged_rows integer NOT NULL DEFAULT 0,
  rejected_rows integer NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX cabys_import_runs_version_idx ON public.cabys_import_runs (version_id);
GRANT SELECT ON public.cabys_versions, public.cabys_codes, public.cabys_import_runs TO authenticated;
GRANT ALL ON public.cabys_versions, public.cabys_codes, public.cabys_import_runs TO service_role;
ALTER TABLE public.cabys_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cabys_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cabys_import_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Back office reads CABYS versions" ON public.cabys_versions FOR SELECT TO authenticated
USING ((SELECT public.auth_has_role('admin')) OR (SELECT public.auth_has_role('inventory')) OR (SELECT public.auth_has_role('accountant')));
CREATE POLICY "Back office reads CABYS codes" ON public.cabys_codes FOR SELECT TO authenticated
USING ((SELECT public.auth_has_role('admin')) OR (SELECT public.auth_has_role('inventory')) OR (SELECT public.auth_has_role('accountant')));
CREATE POLICY "Admins read CABYS import runs" ON public.cabys_import_runs FOR SELECT TO authenticated
USING ((SELECT public.auth_has_role('admin')));

-- Products: fiscal classification
CREATE OR REPLACE FUNCTION public.gti_tarifa_pct(_codigo_tarifa smallint)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _codigo_tarifa
    WHEN 1 THEN 0 WHEN 2 THEN 1 WHEN 3 THEN 2 WHEN 4 THEN 4
    WHEN 8 THEN 13 WHEN 9 THEN 0.5 WHEN 10 THEN 0 WHEN 11 THEN 0 END::numeric
$$;
ALTER TABLE public.products
  ADD COLUMN cabys_code text REFERENCES public.cabys_codes(code) ON DELETE RESTRICT,
  ADD COLUMN tax_code smallint CHECK (tax_code IS NULL OR tax_code = 1),
  ADD COLUMN tax_rate_code smallint CHECK (tax_rate_code IS NULL OR tax_rate_code IN (1, 2, 3, 4, 8, 9, 10, 11)),
  ADD COLUMN gti_unit_code smallint CHECK (gti_unit_code IS NULL OR gti_unit_code IN (1, 2, 5, 100)),
  ADD COLUMN is_service boolean NOT NULL DEFAULT false,
  ADD COLUMN fiscal_confirmed_at timestamptz,
  ADD COLUMN fiscal_confirmed_by uuid,
  ADD CONSTRAINT products_tax_rate_matches_code CHECK (tax_rate_code IS NULL OR tax_rate = public.gti_tarifa_pct(tax_rate_code));
CREATE INDEX products_cabys_code_idx ON public.products (cabys_code);
CREATE INDEX IF NOT EXISTS products_category_id_idx ON public.products (category_id);

-- Sales
ALTER TABLE public.invoices
  ADD COLUMN client_request_id uuid UNIQUE,
  ADD COLUMN supermarket_id uuid REFERENCES public.supermarkets(id) ON DELETE RESTRICT,
  ADD COLUMN cash_register_id uuid REFERENCES public.cash_registers(id) ON DELETE RESTRICT,
  ADD COLUMN document_type text NOT NULL DEFAULT 'TE' CHECK (document_type IN ('TE', 'FE')),
  ADD COLUMN receptor_tipo_ident smallint CHECK (receptor_tipo_ident IS NULL OR receptor_tipo_ident IN (1, 2));
CREATE INDEX invoices_cashier_created_idx ON public.invoices (cashier_id, created_at DESC);
CREATE INDEX invoices_supermarket_idx ON public.invoices (supermarket_id);
CREATE INDEX invoices_cash_register_idx ON public.invoices (cash_register_id);

ALTER TABLE public.invoice_items
  ADD COLUMN gross_amount numeric(14,2),
  ADD COLUMN discount_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  ADD COLUMN discount_code text,
  ADD COLUMN discount_detail text,
  ADD COLUMN cabys_code text,
  ADD COLUMN tax_code smallint,
  ADD COLUMN tax_rate_code smallint,
  ADD COLUMN gti_unit_code smallint,
  ADD COLUMN is_service boolean NOT NULL DEFAULT false,
  ADD COLUMN line_number integer;
COMMENT ON COLUMN public.invoice_items.discount IS 'DEPRECATED: percentage kept for old rows; discount_amount is the fiscal value';
CREATE INDEX IF NOT EXISTS invoice_items_invoice_idx ON public.invoice_items (invoice_id);
CREATE INDEX IF NOT EXISTS invoice_items_product_idx ON public.invoice_items (product_id);

ALTER TABLE public.payment_details
  ADD COLUMN gti_code text CHECK (gti_code IS NULL OR gti_code IN ('1', '2', '3', '4', '5', '6', '7', '99')),
  ADD CONSTRAINT payment_details_method_check CHECK (method IN ('cash', 'card', 'check', 'transfer', 'third_party', 'sinpe', 'digital_platform', 'other'));
CREATE INDEX IF NOT EXISTS payment_details_invoice_idx ON public.payment_details (invoice_id);

-- Fiscal documents
CREATE SEQUENCE public.fiscal_internal_seq;
ALTER TABLE public.comprobantes_electronicos
  ALTER COLUMN consecutivo SET DEFAULT '',
  ADD COLUMN invoice_id uuid REFERENCES public.invoices(id) ON DELETE RESTRICT,
  ADD COLUMN supermarket_id uuid REFERENCES public.supermarkets(id) ON DELETE RESTRICT,
  ADD COLUMN cash_register_id uuid REFERENCES public.cash_registers(id) ON DELETE RESTRICT,
  ADD COLUMN cashier_id uuid,
  ADD COLUMN doc_type text CHECK (doc_type IN ('TE', 'FE', 'NC')),
  ADD COLUMN status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'ISSUED', 'UNKNOWN', 'ACCEPTED', 'REJECTED', 'ERROR')),
  ADD COLUMN idempotency_key uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  ADD COLUMN ambiente text NOT NULL DEFAULT 'TEST' CHECK (ambiente = 'TEST'),
  ADD COLUMN gti_num_cuenta text,
  ADD COLUMN gti_sucursal integer,
  ADD COLUMN gti_terminal integer,
  ADD COLUMN codigo_actividad text,
  ADD COLUMN request_fiscal jsonb,
  ADD COLUMN request_fiscal_at timestamptz,
  ADD COLUMN gti_num_carga text,
  ADD COLUMN gti_estado text,
  ADD COLUMN gti_error text,
  ADD COLUMN gti_fecha text,
  ADD COLUMN gti_codigo text,
  ADD COLUMN gti_detalle text,
  ADD COLUMN gti_num_doc text,
  ADD COLUMN gti_id_documento text,
  ADD COLUMN gti_num_interno text,
  ADD COLUMN consecutivo_gti text CHECK (consecutivo_gti IS NULL OR consecutivo_gti ~ '^[0-9]{20}$'),
  ADD COLUMN issued_at timestamptz,
  ADD COLUMN hacienda_estado text,
  ADD COLUMN hacienda_respuesta jsonb,
  ADD COLUMN hacienda_consultado_at timestamptz,
  ADD COLUMN xml_respuesta text,
  ADD COLUMN comprobante_original_id uuid REFERENCES public.comprobantes_electronicos(id) ON DELETE RESTRICT,
  ADD COLUMN referencia jsonb,
  ADD COLUMN locked_at timestamptz,
  ADD COLUMN locked_by uuid,
  ADD COLUMN lock_token uuid,
  ADD COLUMN needs_admin_review boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT comprobantes_clave_50 CHECK (clave_numerica IS NULL OR clave_numerica ~ '^[0-9]{50}$'),
  ADD CONSTRAINT comprobantes_numero_interno_unique UNIQUE (numero_factura_interno);
COMMENT ON COLUMN public.comprobantes_electronicos.estado IS 'DEPRECATED: replaced by status';
COMMENT ON COLUMN public.comprobantes_electronicos.consecutivo IS 'DEPRECATED: replaced by consecutivo_gti, assigned by GTI';
COMMENT ON COLUMN public.comprobantes_electronicos.payload_solicitud IS 'DEPRECATED: replaced by request_fiscal';
COMMENT ON COLUMN public.comprobantes_electronicos.gti_respuesta IS 'Last sanitized GTI CargarDocumento response';
CREATE UNIQUE INDEX comprobantes_one_original_per_sale ON public.comprobantes_electronicos (invoice_id) WHERE doc_type IN ('TE', 'FE');
CREATE UNIQUE INDEX comprobantes_one_active_credit_note ON public.comprobantes_electronicos (comprobante_original_id)
  WHERE doc_type = 'NC' AND status NOT IN ('ERROR', 'REJECTED');
CREATE INDEX comprobantes_status_created_idx ON public.comprobantes_electronicos (status, created_at DESC, id DESC);
CREATE INDEX comprobantes_cashier_created_idx ON public.comprobantes_electronicos (cashier_id, created_at DESC);
CREATE INDEX comprobantes_created_idx ON public.comprobantes_electronicos (created_at DESC, id DESC);
CREATE INDEX comprobantes_supermarket_idx ON public.comprobantes_electronicos (supermarket_id);
CREATE INDEX comprobantes_register_idx ON public.comprobantes_electronicos (cash_register_id);
CREATE INDEX comprobantes_consecutivo_gti_idx ON public.comprobantes_electronicos (consecutivo_gti);

DROP POLICY IF EXISTS "Users insert own comprobantes" ON public.comprobantes_electronicos;
DROP POLICY IF EXISTS "Creator admins and accountants read comprobantes" ON public.comprobantes_electronicos;
DROP POLICY IF EXISTS "Admins update comprobantes" ON public.comprobantes_electronicos;
CREATE POLICY "Admins and accountants read comprobantes" ON public.comprobantes_electronicos FOR SELECT TO authenticated
USING ((SELECT public.auth_has_role('admin')) OR (SELECT public.auth_has_role('accountant')));
REVOKE ALL ON public.comprobantes_electronicos, public.comprobantes_logs, public.emisor_config FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.comprobantes_electronicos, public.comprobantes_logs FROM authenticated;

CREATE OR REPLACE FUNCTION public.comprobantes_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE requeue boolean := coalesce(current_setting('app.fiscal_requeue', true), '') = 'on';
BEGIN
  IF NEW.numero_factura_interno IS DISTINCT FROM OLD.numero_factura_interno
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.doc_type IS DISTINCT FROM OLD.doc_type
     OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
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
CREATE TRIGGER trg_comprobantes_guard BEFORE UPDATE ON public.comprobantes_electronicos
FOR EACH ROW EXECUTE FUNCTION public.comprobantes_guard();

-- Attempt history (append only)
ALTER TABLE public.comprobantes_logs
  ADD COLUMN actor_id uuid,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN finished_at timestamptz,
  ADD COLUMN gti_num_carga text,
  ADD COLUMN gti_estado text,
  ADD COLUMN gti_error text,
  ADD COLUMN gti_fecha text,
  ADD COLUMN respuestas jsonb,
  ADD COLUMN status_before text,
  ADD COLUMN status_after text;
CREATE INDEX IF NOT EXISTS comprobantes_logs_comprobante_idx ON public.comprobantes_logs (comprobante_id, created_at DESC);
DROP POLICY IF EXISTS "Admins or comprobante creator insert logs" ON public.comprobantes_logs;
CREATE OR REPLACE FUNCTION public.comprobantes_logs_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'El historial de intentos no se puede modificar ni borrar';
END $$;
CREATE TRIGGER trg_comprobantes_logs_append_only BEFORE UPDATE OR DELETE ON public.comprobantes_logs
FOR EACH ROW EXECUTE FUNCTION public.comprobantes_logs_append_only();