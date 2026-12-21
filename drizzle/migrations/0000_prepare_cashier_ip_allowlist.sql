CREATE TABLE public.cashier_access_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  restriction_enabled boolean NOT NULL DEFAULT false,
  CONSTRAINT cashier_ip_enforcement_not_ready CHECK (restriction_enabled = false)
);
GRANT SELECT ON public.cashier_access_settings TO authenticated;
GRANT ALL ON public.cashier_access_settings TO service_role;
ALTER TABLE public.cashier_access_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read cashier access settings" ON public.cashier_access_settings FOR SELECT TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')));
INSERT INTO public.cashier_access_settings (id, restriction_enabled) VALUES (true, false);
COMMENT ON TABLE public.cashier_access_settings IS 'Activation blocked until a verified trusted ingress and complete cashier enforcement are implemented. Saving IPs does not restrict access.';

CREATE TABLE public.cashier_allowed_ips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address inet NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cashier_ip_is_single_host CHECK (masklen(ip_address) = CASE family(ip_address) WHEN 4 THEN 32 ELSE 128 END),
  CONSTRAINT cashier_ip_is_public CHECK (
    (family(ip_address) = 4 AND NOT (ip_address <<= ANY (ARRAY['0.0.0.0/8'::inet,'10.0.0.0/8'::inet,'100.64.0.0/10'::inet,'127.0.0.0/8'::inet,'169.254.0.0/16'::inet,'172.16.0.0/12'::inet,'192.0.0.0/24'::inet,'192.0.2.0/24'::inet,'192.88.99.0/24'::inet,'192.168.0.0/16'::inet,'198.18.0.0/15'::inet,'198.51.100.0/24'::inet,'203.0.113.0/24'::inet,'224.0.0.0/3'::inet])))
    OR (family(ip_address) = 6 AND ip_address <<= '2000::/3'::inet AND NOT (ip_address <<= ANY (ARRAY['2001::/23'::inet,'2001:db8::/32'::inet,'2002::/16'::inet,'3fff::/20'::inet])))
  )
);
CREATE INDEX cashier_allowed_ips_created_at_id_idx ON public.cashier_allowed_ips (created_at DESC, id DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cashier_allowed_ips TO authenticated;
GRANT ALL ON public.cashier_allowed_ips TO service_role;
ALTER TABLE public.cashier_allowed_ips ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read cashier allowed IPs" ON public.cashier_allowed_ips FOR SELECT TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins add cashier allowed IPs" ON public.cashier_allowed_ips FOR INSERT TO authenticated WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins update cashier allowed IPs" ON public.cashier_allowed_ips FOR UPDATE TO authenticated USING ((select public.has_role((select auth.uid()), 'admin'))) WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins remove cashier allowed IPs" ON public.cashier_allowed_ips FOR DELETE TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')));