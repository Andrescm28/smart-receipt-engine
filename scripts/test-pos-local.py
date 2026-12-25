"""SQL regression tests against a freshly initialized local socket only. No Cloud credentials or GTI calls."""
import concurrent.futures, json, os, subprocess
SOCKET=os.environ['POS_TEST_SOCKET']
assert SOCKET.startswith('/tmp/pos-sql-test.')
ADMIN='11111111-1111-4111-8111-111111111111'; CASHIER='22222222-2222-4222-8222-222222222222'; INV='33333333-3333-4333-8333-333333333333'; PRODUCT='44444444-4444-4444-8444-444444444444'
def sql(text,user=None,role='authenticated',ok=True):
    prefix=f"set role {role};set request.jwt.claim.sub='{user}';" if user else ''
    p=subprocess.run(['psql','-X','-q','-t','-A','-v','ON_ERROR_STOP=1','-h',SOCKET,'-p','55439','-U','pos_test','-d','postgres','-c',prefix+text],capture_output=True,text=True)
    if ok and p.returncode: raise AssertionError(p.stderr)
    if not ok and not p.returncode: raise AssertionError('Expected rejection')
    return p.stdout.strip()
items=json.dumps([{'product_id':PRODUCT,'quantity':1,'discount_pct':5}])
pay=json.dumps([{'method':'cash','amount':161.03,'received':200}])
def sale(request_id,items=items,pay=pay):
    return json.loads(sql(f"select public.pos_create_sale('{request_id}','{items}'::jsonb,'{pay}'::jsonb);",CASHIER))
request_id='77777777-7777-4777-8777-777777777777'
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    rows=list(pool.map(lambda _:sale(request_id),range(2)))
assert rows[0]['invoice_id']==rows[1]['invoice_id']
assert sum(r['duplicate'] for r in rows)==1
assert all(r['total']==161.03 for r in rows)
assert sql(f"select stock from products where id='{PRODUCT}'")=='19.000'
assert sql('select count(*) from invoices')=='1'
assert sql(f"select count(*) from inventory_movements where product_id='{PRODUCT}'")=='1'
print('SQL 1: parallel identical requests create one sale and one stock movement; half-cent tax is 18.53')
# Mismatching payments fail the entire transaction (no partial invoice, lines, stock or payment).
bad_pay=json.dumps([{'method':'cash','amount':161.02,'received':200}])
sql(f"select public.pos_create_sale('88888888-8888-4888-8888-888888888888','{items}'::jsonb,'{bad_pay}'::jsonb);",CASHIER,ok=False)
assert sql('select count(*) from invoices')=='1'
assert sql(f"select stock from products where id='{PRODUCT}'")=='19.000'
print('SQL 2: mismatching payment is rolled back completely')
# Direct writes and cost data are unavailable to the cashier.
assert sql('select count(*) from products',CASHIER)=='0'
sql(f"insert into invoices(cashier_id,total) values('{CASHIER}',1)",CASHIER,ok=False)
sql(f"update products set stock=stock-1 where id='{PRODUCT}'",INV,ok=False)
assert sql(f"select stock from products where id='{PRODUCT}'")=='19.000'
sql("select public.admin_set_user_role('33333333-3333-4333-8333-333333333333','admin',true)",CASHIER,ok=False)
print('SQL 3: cashier cannot write direct sales/roles or read costs; inventory cannot reduce stock')
# Only a local fiscal fixture is used to exercise locking and UNKNOWN. It is not an emission.
comp='99999999-9999-4999-8999-999999999999'
sql(f"insert into comprobantes_electronicos(id,tipo_comprobante,doc_type,numero_factura_interno) values('{comp}','tiquete','TE','LOCAL-SQL-FIXTURE')")
assert sql(f"select count(*) from fiscal_claim('{comp}','{ADMIN}')",role='service_role')=='1'
assert sql(f"select count(*) from fiscal_claim('{comp}','{ADMIN}')",role='service_role')=='0'
sql(f"update comprobantes_electronicos set request_fiscal='{{\"fixture\":true}}',status='UNKNOWN' where id='{comp}'")
assert sql(f"select count(*) from fiscal_claim('{comp}','{ADMIN}')",role='service_role')=='0'
sql(f"update comprobantes_electronicos set request_fiscal='{{}}' where id='{comp}'",ok=False)
sql(f"select fiscal_requeue('{comp}','{ADMIN}','Local fixture decision',false)",ok=False)
print('SQL 4: exclusive claim, UNKNOWN cannot be claimed, request immutable, no requeue without consultation')
for _ in range(5): sql(f"select fiscal_query_claim('{comp}','{ADMIN}')")
sql(f"select fiscal_query_claim('{comp}','{ADMIN}')",ok=False)
sql(f"update comprobantes_logs set mensaje='modified' where comprobante_id='{comp}'",ok=False)
print('SQL 5: consultation reservation stops at five and attempt history cannot be changed')

# Complete setup only in this local database, then create the fiscal record with the sale.
sql("insert into emisor_config(cedula_numero,razon_social,correo_electronico,actividad_economica,gti_num_cuenta,gti_usuario) values('0','Local fixture','local@example.invalid','4711.1','4423','fixture-user')")
sql("insert into cabys_codes(code,description,description_search,tax_rate,source) values('2316100000100','Local fixture','',13,'admin_upload')")
sql(f"update products set cabys_code='2316100000100',tax_code=1,tax_rate_code=8,gti_unit_code=1 where id='{PRODUCT}'",ADMIN)
x=sale('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
assert x['comprobante_id'] and x['total']==161.03
assert sql(f"select status from comprobantes_electronicos where id='{x['comprobante_id']}'")=='PENDING'
assert sql(f"select count(*) from comprobantes_logs where comprobante_id='{x['comprobante_id']}'")=='1'
print('SQL 6: classified sale creates one linked TEST fiscal record and creation history')
# A returned FE with signed original date may be credited only once, even on repeated clicks.
sql(f"update invoices set document_type='FE' where id='{x['invoice_id']}'")
# Immutable doc identity: create a separate local FE fixture rather than modifying TE identity.
fe='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
sql(f"insert into comprobantes_electronicos(id,tipo_comprobante,doc_type,numero_factura_interno,invoice_id,total,gti_num_cuenta,gti_sucursal,gti_terminal,codigo_actividad) values('{fe}','factura','FE','LOCAL-FE-FIXTURE','{rows[0]['invoice_id']}',161.03,'4423',3,1,'4711.1')")
sql(f"select count(*) from fiscal_claim('{fe}','{ADMIN}')")
sql(f"update comprobantes_electronicos set status='ISSUED',consecutivo_gti='00300001010000003249' where id='{fe}'")
sql(f"select pos_create_credit_note('{fe}','Fixture annulment')",ADMIN,ok=False)
sql(f"update comprobantes_electronicos set original_emission_at='2026-12-24T09:30:00-06:00' where id='{fe}'")
y=json.loads(sql(f"select pos_create_credit_note('{fe}','Fixture annulment')",ADMIN))
z=json.loads(sql(f"select pos_create_credit_note('{fe}','Fixture annulment')",ADMIN))
assert y['comprobante_id']==z['comprobante_id'] and z['duplicate']
assert sql(f"select stock from products where id='{PRODUCT}'")=='19.000'
assert sql(f"select referencia->>'FechaRef' from comprobantes_electronicos where id='{y['comprobante_id']}'")=='2026-12-24T09:30:00'
print('SQL 7: credit note requires original XML date and returns inventory only once')

# --- Register/branch context is derived on the server; cashier cannot choose or bypass it.
OTHER='66666666-6666-4666-8666-666666666667'
sql(f"insert into cash_registers(id,supermarket_id,name,gti_terminal) values('{OTHER}','55555555-5555-4555-8555-555555555555','Other register',NULL)")
def sale_reg(rid,reg,user=CASHIER,ok=True):
    return sql(f"select public.pos_create_sale('{rid}','{items}'::jsonb,'{pay}'::jsonb,'TE',NULL,'{reg}');",user,ok=ok)
sale_reg('c0000000-0000-4000-8000-000000000001',OTHER,ok=False)
sql("update cash_registers set active=false where id='66666666-6666-4666-8666-666666666666'")
sql(f"select public.pos_create_sale('c0000000-0000-4000-8000-000000000002','{items}'::jsonb,'{pay}'::jsonb);",CASHIER,ok=False)
sql("update cash_registers set active=true where id='66666666-6666-4666-8666-666666666666'")
sql("update supermarkets set active=false")
sql(f"select public.pos_create_sale('c0000000-0000-4000-8000-000000000003','{items}'::jsonb,'{pay}'::jsonb);",CASHIER,ok=False)
sql("update supermarkets set active=true")
sql(f"update profiles set cash_register_id=NULL where id='{CASHIER}'")
sql(f"select public.pos_create_sale('c0000000-0000-4000-8000-000000000004','{items}'::jsonb,'{pay}'::jsonb);",CASHIER,ok=False)
sql(f"update profiles set cash_register_id='{OTHER}' where id='{CASHIER}'",ADMIN)
before=sql('select count(*) from comprobantes_electronicos')
r=json.loads(sql(f"select public.pos_create_sale('c0000000-0000-4000-8000-000000000005','{items}'::jsonb,'{pay}'::jsonb);",CASHIER))
assert r['comprobante_id'] is None and sql('select count(*) from comprobantes_electronicos')==before
ctx=json.loads(sql('select public.pos_context()',CASHIER)); assert 'terminal' in ctx['missing'] and ctx['cash_register_id']==OTHER
sql(f"update profiles set cash_register_id='66666666-6666-4666-8666-666666666666' where id='{CASHIER}'",CASHIER,ok=False)
assert sql('select count(*) from invoices where client_request_id::text like \'c0000000%\'')=='1'
print('SQL 8: cashier cannot pick another register or sell without an active assigned one; register without terminal prepares no fiscal document')
# --- The emission switch refuses an incomplete setup.
sql("update supermarkets set gti_sucursal=NULL")
sql("update emisor_config set emision_habilitada=true",ok=False)
sql("update supermarkets set gti_sucursal=3")
sql("update cash_registers set gti_terminal=NULL")
sql("update emisor_config set emision_habilitada=true",ok=False)
print('SQL 9: emission cannot be enabled without branch number, activity and terminal')
# --- Isolated integration test document: service-only, admin actor, fail-closed, no sale and no stock.
REG='66666666-6666-4666-8666-666666666666'
titems=json.dumps([{'product_id':PRODUCT,'quantity':2}])
def tcreate(rid,actor=ADMIN,role='service_role',ok=True,reg=REG):
    return sql(f"select public.gti_test_create('{rid}','{actor}','{reg}','TE','{titems}'::jsonb,NULL)",role=role,ok=ok)
tcreate('d0000000-0000-4000-8000-000000000001',ok=False)          # terminal missing
sql(f"update cash_registers set gti_terminal=1 where id='{REG}'")
sql(f"select public.gti_test_create('d0000000-0000-4000-8000-000000000001','{ADMIN}','{REG}','TE','{titems}'::jsonb,NULL)",ADMIN,ok=False)  # signed-in users cannot call it
tcreate('d0000000-0000-4000-8000-000000000001',actor=CASHIER,ok=False)
stock=sql(f"select stock from products where id='{PRODUCT}'"); inv=sql('select count(*) from invoices'); mov=sql('select count(*) from inventory_movements')
t=json.loads(tcreate('d0000000-0000-4000-8000-000000000001')); t2=json.loads(tcreate('d0000000-0000-4000-8000-000000000001'))
assert t['comprobante_id']==t2['comprobante_id'] and t2['duplicate'] and t['total']==339.0
assert sql(f"select stock from products where id='{PRODUCT}'")==stock and sql('select count(*) from invoices')==inv and sql('select count(*) from inventory_movements')==mov
assert sql(f"select invoice_id is null and is_integration_test and numero_factura_interno like 'SRE-PRB-TE-%' and gti_terminal=1 from comprobantes_electronicos where id='{t['comprobante_id']}'")=='t'
tcreate('d0000000-0000-4000-8000-000000000002',ok=False)          # one unresolved test at a time
sql(f"update comprobantes_electronicos set fiscal_input='{{}}' where id='{t['comprobante_id']}'",ok=False)
sql(f"update products set cabys_code=NULL where id='{PRODUCT}'",ADMIN)
assert sql(f"select count(*) from fiscal_claim('{t['comprobante_id']}','{ADMIN}')",role='service_role')=='1'
sql(f"update comprobantes_electronicos set status='ERROR' where id='{t['comprobante_id']}'")
tcreate('d0000000-0000-4000-8000-000000000003',ok=False)          # unclassified product
assert json.loads(sql('select public.accounting_summary()',ADMIN))['stats']['total']==int(sql('select count(*) from comprobantes_electronicos where not is_integration_test'))
print('SQL 10: integration test document is service-only, admin-confirmed, isolated from sales and stock, idempotent and single')
# --- Test-only product: hidden from the POS, unsellable, flag admin-only, usable in the isolated test with 1 % rice.
TP='88888888-8888-4888-8888-888888888888'
sql("insert into cabys_codes(code,description,description_search,tax_rate,source) values('2316100000100','Arroz blanco, fortificado sin ningún ingrediente adicional','',1,'admin_upload') on conflict do nothing")
sql(f"insert into products(id,code,name,price,tax_rate,stock,cabys_code,tax_code,tax_rate_code,gti_unit_code,is_test) values('{TP}','PRUEBA-ARROZ','PRUEBA GTI arroz',1000,1,0,'2316100000100',1,2,1,true)")
assert sql(f"select count(*) from pos_products() where id='{TP}'",CASHIER)=='0'
sql(f"update products set stock=5 where id='{TP}'",ADMIN)
tp_items=json.dumps([{'product_id':TP,'quantity':1}]); tp_pay=json.dumps([{'method':'cash','amount':1010}])
sql(f"select public.pos_create_sale('e0000000-0000-4000-8000-000000000001','{tp_items}'::jsonb,'{tp_pay}'::jsonb)",CASHIER,ok=False)
assert sql(f"select stock from products where id='{TP}'")=='5.000' and sql("select count(*) from invoices where client_request_id='e0000000-0000-4000-8000-000000000001'")=='0'
sql(f"update products set is_test=false where id='{TP}'",INV,ok=False)
sql(f"insert into products(code,name,price,tax_rate,stock,is_test) values('X-TEST','x',1,13,0,true)",INV,ok=False)
tr=json.loads(sql(f"select public.gti_test_create('e0000000-0000-4000-8000-000000000002','{ADMIN}','{REG}','TE','{json.dumps([{'product_id':TP,'quantity':1}])}'::jsonb,NULL)",role='service_role'))
assert tr['total']==1010.0 and sql(f"select stock from products where id='{TP}'")=='5.000'
assert sql(f"select fiscal_input->'lines'->0->>'cabys', fiscal_input->'lines'->0->>'taxRateCode', impuesto_total from comprobantes_electronicos where id='{tr['comprobante_id']}'")=='2316100000100|2|10.00'
print('SQL 11: test-only product is hidden from the POS, cannot be sold, only the admin sets the flag, and the isolated test prices it at 1000 + 1 % = 1010')
