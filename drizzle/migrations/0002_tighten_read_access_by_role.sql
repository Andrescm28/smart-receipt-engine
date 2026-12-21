-- products
DROP POLICY IF EXISTS "Products readable by authenticated" ON public.products;
DROP POLICY IF EXISTS "Admins manage products" ON public.products;
DROP POLICY IF EXISTS "Inventory can insert products" ON public.products;
DROP POLICY IF EXISTS "Inventory can update products" ON public.products;

CREATE POLICY "Staff read products" ON public.products FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid())));

CREATE POLICY "Admins and inventory add products" ON public.products FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role IN ('admin'::public.app_role, 'inventory'::public.app_role)));

CREATE POLICY "Admins and inventory update products" ON public.products FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role IN ('admin'::public.app_role, 'inventory'::public.app_role)))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role IN ('admin'::public.app_role, 'inventory'::public.app_role)));

CREATE POLICY "Admins delete products" ON public.products FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

-- profiles
DROP POLICY IF EXISTS "Profiles viewable by authenticated" ON public.profiles;
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;
DROP POLICY IF EXISTS "Admins manage profiles" ON public.profiles;
DROP POLICY IF EXISTS "Admins can update all profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;

CREATE POLICY "Own profile or admin read profiles" ON public.profiles FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

CREATE POLICY "Admins add profiles" ON public.profiles FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

CREATE POLICY "Own profile or admin update profiles" ON public.profiles FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role))
WITH CHECK (id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

CREATE POLICY "Admins delete profiles" ON public.profiles FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

-- supermarkets
DROP POLICY IF EXISTS "Authenticated can view supermarkets" ON public.supermarkets;
DROP POLICY IF EXISTS "Admins manage supermarkets insert" ON public.supermarkets;
DROP POLICY IF EXISTS "Admins manage supermarkets update" ON public.supermarkets;
DROP POLICY IF EXISTS "Admins manage supermarkets delete" ON public.supermarkets;

CREATE POLICY "Admins or assigned staff read supermarkets" ON public.supermarkets FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role)
  OR id IN (SELECT p.supermarket_id FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
);

CREATE POLICY "Admins add supermarkets" ON public.supermarkets FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

CREATE POLICY "Admins update supermarkets" ON public.supermarkets FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

CREATE POLICY "Admins delete supermarkets" ON public.supermarkets FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

-- emisor_config
DROP POLICY IF EXISTS "Authenticated users can view emisor config" ON public.emisor_config;
DROP POLICY IF EXISTS "Admins insert emisor" ON public.emisor_config;
DROP POLICY IF EXISTS "Admins update emisor" ON public.emisor_config;
DROP POLICY IF EXISTS "Admins delete emisor" ON public.emisor_config;

CREATE POLICY "Admins and accountants read emisor" ON public.emisor_config FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role IN ('admin'::public.app_role, 'accountant'::public.app_role)));

CREATE POLICY "Admins insert emisor" ON public.emisor_config FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

CREATE POLICY "Admins update emisor" ON public.emisor_config FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

CREATE POLICY "Admins delete emisor" ON public.emisor_config FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

-- comprobantes_electronicos
DROP POLICY IF EXISTS "Authenticated users can view comprobantes" ON public.comprobantes_electronicos;
DROP POLICY IF EXISTS "Admins update comprobantes" ON public.comprobantes_electronicos;

CREATE POLICY "Creator admins and accountants read comprobantes" ON public.comprobantes_electronicos FOR SELECT TO authenticated
USING (
  created_by = (SELECT auth.uid())
  OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role IN ('admin'::public.app_role, 'accountant'::public.app_role))
);

CREATE POLICY "Admins update comprobantes" ON public.comprobantes_electronicos FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

-- comprobantes_logs
DROP POLICY IF EXISTS "Authenticated users can view logs" ON public.comprobantes_logs;
DROP POLICY IF EXISTS "Authenticated insert logs" ON public.comprobantes_logs;

CREATE POLICY "Admins and accountants read logs" ON public.comprobantes_logs FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role IN ('admin'::public.app_role, 'accountant'::public.app_role)));

CREATE POLICY "Admins or comprobante creator insert logs" ON public.comprobantes_logs FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role)
  OR comprobante_id IN (SELECT c.id FROM public.comprobantes_electronicos c WHERE c.created_by = (SELECT auth.uid()))
);

-- inventory_movements
DROP POLICY IF EXISTS "Movements readable by authenticated" ON public.inventory_movements;
DROP POLICY IF EXISTS "Admins manage movements" ON public.inventory_movements;
DROP POLICY IF EXISTS "Authenticated insert own movements" ON public.inventory_movements;

CREATE POLICY "Admins inventory and author read movements" ON public.inventory_movements FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role IN ('admin'::public.app_role, 'inventory'::public.app_role))
);

CREATE POLICY "Insert own movements or admin" ON public.inventory_movements FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid()) OR user_id IS NULL
  OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role)
);

CREATE POLICY "Admins update movements" ON public.inventory_movements FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));

CREATE POLICY "Admins delete movements" ON public.inventory_movements FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'admin'::public.app_role));