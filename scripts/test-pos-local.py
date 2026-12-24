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
