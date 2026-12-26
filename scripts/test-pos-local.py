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
# The catalogue now says 1 %: the already classified fixture product follows it, and the sale made at 13 % keeps its snapshot.
sql(f"update products set cabys_code='2316100000100' where id='{PRODUCT}'",ADMIN)
sql("update cabys_codes set tax_rate=1,tax_raw='0.01',description='Arroz blanco, fortificado sin ningún ingrediente adicional' where code='2316100000100'")
assert sql(f"select tax_rate,tax_rate_code,fiscal_confirmed_at is not null from products where id='{PRODUCT}'")=='1.00|2|t'
assert sql(f"select tax_rate,tax_rate_code,tax_amount from invoice_items where invoice_id='{x['invoice_id']}'")=='13.00|8|18.53'
assert sql(f"select tax_rate_before,tax_rate_after,reason from product_tax_changes where product_id='{PRODUCT}' order by created_at desc limit 1")=='13.00|1.00|Cambio de tarifa en el catálogo CABYS'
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

# --- CABYS is the only source of a product's VAT: client values are replaced, catalogue changes propagate, history is kept.
def err(text,user=None,role='authenticated'):
    prefix=f"set role {role};set request.jwt.claim.sub='{user}';" if user else ''
    p=subprocess.run(['psql','-X','-q','-t','-A','-v','ON_ERROR_STOP=1','-h',SOCKET,'-p','55439','-U','pos_test','-d','postgres','-c',prefix+text],capture_output=True,text=True)
    assert p.returncode, 'Expected rejection'
    return p.stderr
sql("insert into cabys_codes(code,description,description_search,tax_rate,tax_raw,source) values('2211001030000','Leche','',1,'0.01','admin_upload'),('2449001000000','Gaseosa','',13,'0.13','admin_upload'),('3221000000000','Libros','',0,'Exento','admin_upload'),('9999999999999','Cero sin explicar','',0,NULL,'hacienda_api'),('8888888888888','Tarifa rara','',7,'0.07','admin_upload'),('7777777777777','Retirado','',13,'0.13','admin_upload')")
sql("update cabys_codes set active=false where code='7777777777777'")
P2='12121212-1212-4212-8212-121212121212'
# Inventory user tries to force 0 % / code 10 and a confirmation stamp on a 1 % code.
sql(f"insert into products(id,code,name,price,stock,cabys_code,tax_rate,tax_code,tax_rate_code,gti_unit_code,fiscal_confirmed_at) values('{P2}','P2','Leche fixture',1000,10,'2211001030000',0,1,10,1,'2000-01-01')",INV)
assert sql(f"select tax_rate,tax_code,tax_rate_code,fiscal_confirmed_at>'2020-01-01',fiscal_confirmed_by from products where id='{P2}'")==f'1.00|1|2|t|{INV}'
sql(f"update products set tax_rate=13,tax_rate_code=8,tax_code=NULL where id='{P2}'",INV)
assert sql(f"select tax_rate,tax_code,tax_rate_code from products where id='{P2}'")=='1.00|1|2'
assert sql(f"select count(*) from product_tax_changes where product_id='{P2}'")=='1'
# No code: general 13 %, never confirmed, whatever the client sends.
sql("insert into products(code,name,price,stock,tax_rate,tax_code,tax_rate_code,gti_unit_code) values('P3','Sin código',10,1,0,1,10,1)",INV)
assert sql("select tax_rate,tax_code is null,tax_rate_code is null,fiscal_confirmed_at is null from products where code='P3'")=='13.00|t|t|t'
# The cashier has no write path to products at all.
sql(f"update products set tax_rate=0,cabys_code='3221000000000' where id='{P2}'",CASHIER)
assert sql(f"select tax_rate,cabys_code from products where id='{P2}'")=='1.00|2211001030000'
# A tampered sale payload cannot carry a rate: the line is taxed with the catalogue rate.
tam=json.dumps([{'product_id':P2,'quantity':1,'discount_pct':0,'tax_rate':0,'tax_rate_code':10,'price':1}])
r=json.loads(sql(f"select public.pos_create_sale('f0000000-0000-4000-8000-000000000001','{tam}'::jsonb,'{json.dumps([{'method':'cash','amount':1010}])}'::jsonb)",CASHIER))
assert r['tax_total']==10 and r['total']==1010
assert sql(f"select tax_rate,tax_rate_code,tax_amount,unit_price from invoice_items where invoice_id='{r['invoice_id']}'")=='1.00|2|10.00|1000.00'
sql(f"select public.pos_create_sale('f0000000-0000-4000-8000-000000000002','{tam}'::jsonb,'{json.dumps([{'method':'cash','amount':1000}])}'::jsonb)",CASHIER,ok=False)
# Changing the code recalculates; the earlier line keeps 1 %.
sql(f"update products set cabys_code='2449001000000' where id='{P2}'",ADMIN)
assert sql(f"select tax_rate,tax_rate_code from products where id='{P2}'")=='13.00|8'
assert sql(f"select tax_rate from invoice_items where invoice_id='{r['invoice_id']}'")=='1.00'
# Exento named by the catalogue -> code 10; an unexplained 0 or an unmapped rate has no code and blocks emission.
sql(f"update products set cabys_code='3221000000000' where id='{P2}'",ADMIN)
assert sql(f"select tax_rate,tax_rate_code,fiscal_confirmed_at is not null from products where id='{P2}'")=='0.00|10|t'
sql(f"update products set cabys_code='9999999999999' where id='{P2}'",ADMIN)
assert sql(f"select tax_rate,tax_rate_code is null,fiscal_confirmed_at is null from products where id='{P2}'")=='0.00|t|t'
assert sql(f"select fiscal_ready from pos_products() where id='{P2}'",CASHIER)=='f'
sql(f"select count(*) from fiscal_claim('{tr['comprobante_id']}','{ADMIN}')",role='service_role'); sql(f"update comprobantes_electronicos set status='ERROR' where id='{tr['comprobante_id']}'")
assert 'clasificación fiscal' in err(f"select public.gti_test_create('f0000000-0000-4000-8000-000000000003','{ADMIN}','{REG}','TE','{json.dumps([{'product_id':P2,'quantity':1}])}'::jsonb,NULL)",role='service_role')
sql(f"update products set cabys_code='8888888888888' where id='{P2}'",ADMIN)
assert sql(f"select tax_rate,tax_rate_code is null from products where id='{P2}'")=='7.00|t'
assert 'no está vigente' in err(f"update products set cabys_code='7777777777777' where id='{P2}'",ADMIN)
assert 'cabys' in err(f"update products set cabys_code='1111111111111' where id='{P2}'",ADMIN).lower()
# The catalogue changes a rate or retires a code: products follow in the same statement, with history; price and stock stay.
sql(f"update products set cabys_code='2211001030000' where id='{P2}'",ADMIN)
before=sql(f"select price,stock from products where id='{P2}'")
sql("update cabys_codes set tax_rate=2,tax_raw='0.02' where code='2211001030000'")
assert sql(f"select tax_rate,tax_rate_code,fiscal_confirmed_at is not null from products where id='{P2}'")=='2.00|3|t' and sql(f"select price,stock from products where id='{P2}'")==before
sql("update cabys_codes set active=false where code='2211001030000'")
assert sql(f"select tax_rate_code is null,fiscal_confirmed_at is null,cabys_code from products where id='{P2}'")=='t|t|2211001030000'
assert sql(f"select reason from product_tax_changes where product_id='{P2}' order by created_at desc limit 1")=='El código CABYS dejó de estar vigente en el catálogo'
sql("update cabys_codes set active=true where code='2211001030000'")
assert sql(f"select tax_rate_code from products where id='{P2}'")=='3'
assert sql(f"select tax_rate from invoice_items where invoice_id='{r['invoice_id']}'")=='1.00'
n=sql(f"select count(*) from product_tax_changes where product_id='{P2}'"); assert int(n)>=9
assert 'no se puede modificar' in err("delete from product_tax_changes")
sql(f"insert into product_tax_changes(product_id,reason) values('{P2}','x')",ADMIN,ok=False)
assert sql('select count(*) from product_tax_changes',CASHIER)=='0'
# The import keeps the original cell and a re-import changes nothing.
run=sql("select public.cabys_import_start('Local v2',NULL,NULL,'f.xlsx','{}'::jsonb)",ADMIN)
rows_=json.dumps([{'code':'3222000000100','description':'Diccionarios','tax_rate':0,'tax_raw':'Exento','categories':[]},{'code':'2211001030000','description':'Leche','tax_rate':1,'tax_raw':'0.01','categories':[]}])
assert json.loads(sql(f"select public.cabys_import_batch('{run}','{rows_}'::jsonb)",ADMIN))=={'inserted':1,'updated':1,'unchanged':0,'rejected':0}
assert json.loads(sql(f"select public.cabys_import_batch('{run}','{rows_}'::jsonb)",ADMIN))['unchanged']==2
assert sql("select public.cabys_tarifa_code(tax_rate,tax_raw) from cabys_codes where code='3222000000100'")=='10' and sql(f"select tax_rate,tax_rate_code from products where id='{P2}'")=='1.00|2'
assert sql("select tax_rate_code from cabys_search_fiscal('3221000000000')",INV)=='10' and sql("select tax_rate_code is null from cabys_search_fiscal('9999999999999')",INV)=='t'
assert sql("select string_agg(public.cabys_tarifa_code(r,'x')::text,',') from unnest(array[1,2,4,13,0.5]) r")=='2,3,4,8,9'
print('SQL 12: product VAT comes only from CABYS; forced rates are replaced, tampered sale payload is ignored, unexplained 0 % blocks emission, catalogue changes propagate with history and old lines keep their rate')
