-- Isolated test database fixtures only; never load into Cloud.
INSERT INTO public.profiles(id,full_name) VALUES
 ('11111111-1111-4111-8111-111111111111','Fixture admin'),
 ('22222222-2222-4222-8222-222222222222','Fixture cashier'),
 ('33333333-3333-4333-8333-333333333333','Fixture inventory');
INSERT INTO public.user_roles(user_id,role) VALUES
 ('11111111-1111-4111-8111-111111111111','admin'),
 ('22222222-2222-4222-8222-222222222222','cashier'),
 ('33333333-3333-4333-8333-333333333333','inventory');
INSERT INTO public.products(id,code,name,price,tax_rate,stock) VALUES
 ('44444444-4444-4444-8444-444444444444','FIXTURE','Fixture product',150,13,20);
INSERT INTO public.supermarkets(id,name,gti_sucursal,codigo_actividad) VALUES
 ('55555555-5555-4555-8555-555555555555','Fixture branch',3,'4711.1');
INSERT INTO public.cash_registers(id,supermarket_id,name,gti_terminal) VALUES
 ('66666666-6666-4666-8666-666666666666','55555555-5555-4555-8555-555555555555','Fixture register',1);
UPDATE public.profiles SET supermarket_id='55555555-5555-4555-8555-555555555555',cash_register_id='66666666-6666-4666-8666-666666666666'
 WHERE id='22222222-2222-4222-8222-222222222222';
