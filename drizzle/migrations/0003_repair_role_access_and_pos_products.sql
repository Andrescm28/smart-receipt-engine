-- Role helper without a user id argument: callers can only ask about themselves.
CREATE OR REPLACE FUNCTION public.auth_has_role(_role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = _role)
$$;
REVOKE EXECUTE ON FUNCTION public.auth_has_role(public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.auth_has_role(public.app_role) TO authenticated, service_role;

-- user_roles: admins read everyone's roles
DROP POLICY IF EXISTS "Users can read own roles" ON public.user_roles;
CREATE POLICY "Own roles or admin read roles" ON public.user_roles FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR (SELECT public.auth_has_role('admin')));

CREATE OR REPLACE FUNCTION public.admin_set_user_role(p_user_id uuid, p_role public.app_role, p_grant boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.auth_has_role('admin') THEN
    RAISE EXCEPTION 'Solo el administrador puede cambiar roles' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'Usuario no encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF p_grant THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (p_user_id, p_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    IF p_user_id = auth.uid() AND p_role = 'admin' THEN
      RAISE EXCEPTION 'No puede quitarse su propio rol de administrador' USING ERRCODE = '42501';
    END IF;
    DELETE FROM public.user_roles WHERE user_id = p_user_id AND role = p_role;
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_set_user_role(uuid, public.app_role, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, public.app_role, boolean) TO authenticated, service_role;

-- invoices
DROP POLICY IF EXISTS "Admins delete invoices" ON public.invoices;
DROP POLICY IF EXISTS "Authenticated create own invoices" ON public.invoices;
DROP POLICY IF EXISTS "Cashiers read own invoices, admins all" ON public.invoices;
DROP POLICY IF EXISTS "Admins update invoices" ON public.invoices;
CREATE POLICY "Own sales, admins and accountants read invoices" ON public.invoices FOR SELECT TO authenticated
USING (cashier_id = (SELECT auth.uid()) OR (SELECT public.auth_has_role('admin')) OR (SELECT public.auth_has_role('accountant')));

-- invoice_items
DROP POLICY IF EXISTS "Admins manage items" ON public.invoice_items;
DROP POLICY IF EXISTS "Insert items on own invoices" ON public.invoice_items;
DROP POLICY IF EXISTS "Items follow invoice access" ON public.invoice_items;
CREATE POLICY "Items follow invoice access" ON public.invoice_items FOR SELECT TO authenticated
USING (invoice_id IN (SELECT i.id FROM public.invoices i));

-- payment_details
DROP POLICY IF EXISTS "Admins manage payments" ON public.payment_details;
DROP POLICY IF EXISTS "Insert payments on own invoices" ON public.payment_details;
DROP POLICY IF EXISTS "Payments follow invoice access" ON public.payment_details;
CREATE POLICY "Payments follow invoice access" ON public.payment_details FOR SELECT TO authenticated
USING (invoice_id IN (SELECT i.id FROM public.invoices i));

REVOKE INSERT, UPDATE, DELETE ON public.invoices, public.invoice_items, public.payment_details FROM authenticated, anon;
REVOKE ALL ON public.invoices, public.invoice_items, public.payment_details FROM anon;

-- cash_cuts
DROP POLICY IF EXISTS "Admins manage cuts" ON public.cash_cuts;
DROP POLICY IF EXISTS "Cashiers create own cuts" ON public.cash_cuts;
DROP POLICY IF EXISTS "Cashiers see own cuts, admins all" ON public.cash_cuts;
CREATE POLICY "Own cuts or admin read cuts" ON public.cash_cuts FOR SELECT TO authenticated
USING (cashier_id = (SELECT auth.uid()) OR (SELECT public.auth_has_role('admin')));
CREATE POLICY "Own cuts or admin add cuts" ON public.cash_cuts FOR INSERT TO authenticated
WITH CHECK (cashier_id = (SELECT auth.uid()) OR (SELECT public.auth_has_role('admin')));
CREATE POLICY "Admins update cuts" ON public.cash_cuts FOR UPDATE TO authenticated
USING ((SELECT public.auth_has_role('admin'))) WITH CHECK ((SELECT public.auth_has_role('admin')));
CREATE POLICY "Admins delete cuts" ON public.cash_cuts FOR DELETE TO authenticated
USING ((SELECT public.auth_has_role('admin')));
REVOKE ALL ON public.cash_cuts FROM anon;

-- categories
DROP POLICY IF EXISTS "Admins manage categories" ON public.categories;
DROP POLICY IF EXISTS "Categories readable by authenticated" ON public.categories;
CREATE POLICY "Staff read categories" ON public.categories FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid())));
CREATE POLICY "Admins add categories" ON public.categories FOR INSERT TO authenticated
WITH CHECK ((SELECT public.auth_has_role('admin')));
CREATE POLICY "Admins update categories" ON public.categories FOR UPDATE TO authenticated
USING ((SELECT public.auth_has_role('admin'))) WITH CHECK ((SELECT public.auth_has_role('admin')));
CREATE POLICY "Admins delete categories" ON public.categories FOR DELETE TO authenticated
USING ((SELECT public.auth_has_role('admin')));
REVOKE ALL ON public.categories FROM anon;

-- inventory_adjustment_requests
DROP POLICY IF EXISTS "Inventory and admin can create requests" ON public.inventory_adjustment_requests;
DROP POLICY IF EXISTS "Requesters and admins can view requests" ON public.inventory_adjustment_requests;
DROP POLICY IF EXISTS "Only admin can review requests" ON public.inventory_adjustment_requests;
CREATE POLICY "Inventory and admin create requests" ON public.inventory_adjustment_requests FOR INSERT TO authenticated
WITH CHECK (requested_by = (SELECT auth.uid()) AND status = 'pending' AND reviewed_by IS NULL
  AND ((SELECT public.auth_has_role('inventory')) OR (SELECT public.auth_has_role('admin'))));
CREATE POLICY "Requesters and admins read requests" ON public.inventory_adjustment_requests FOR SELECT TO authenticated
USING (requested_by = (SELECT auth.uid()) OR (SELECT public.auth_has_role('admin')));
CREATE POLICY "Admins review requests" ON public.inventory_adjustment_requests FOR UPDATE TO authenticated
USING ((SELECT public.auth_has_role('admin'))) WITH CHECK ((SELECT public.auth_has_role('admin')));
REVOKE ALL ON public.inventory_adjustment_requests FROM anon;

-- products: full rows (with cost) only for admin and inventory; cashiers use pos_products()
DROP POLICY IF EXISTS "Staff read products" ON public.products;
CREATE POLICY "Admins and inventory read products" ON public.products FOR SELECT TO authenticated
USING ((SELECT public.auth_has_role('admin')) OR (SELECT public.auth_has_role('inventory')));
REVOKE ALL ON public.products FROM anon;

CREATE OR REPLACE FUNCTION public.pos_products()
RETURNS TABLE (id uuid, code text, name text, price numeric, unit text, stock numeric, tax_rate numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.auth_has_role('cashier') OR public.auth_has_role('admin')) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.id, p.code, p.name, p.price, p.unit, p.stock, p.tax_rate
               FROM public.products p WHERE p.active ORDER BY p.name, p.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.pos_products() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pos_products() TO authenticated, service_role;

-- profiles: only admins change a person's branch assignment
CREATE OR REPLACE FUNCTION public.protect_profile_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.supermarket_id IS DISTINCT FROM OLD.supermarket_id
     AND auth.uid() IS NOT NULL AND NOT public.auth_has_role('admin') THEN
    RAISE EXCEPTION 'Solo el administrador puede cambiar la sucursal asignada' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.protect_profile_assignment() FROM public, anon, authenticated;
CREATE TRIGGER trg_protect_profile_assignment BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_profile_assignment();
REVOKE ALL ON public.profiles, public.user_roles, public.supermarkets FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.user_roles FROM authenticated;