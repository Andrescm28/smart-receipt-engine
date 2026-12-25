import { describe, it, expect } from 'vitest';
import { evaluatePreflight, lineTotalsCents, PREVIEW_NUMERO, type PreflightInput } from '../../supabase/functions/_shared/gti/preflight';
import { gtiCargarDocumento, gtiConsultaXmlEnviado, gtiEstadoHacienda, gtiPdfEmision, GTI_SANDBOX_BASE } from '../../supabase/functions/_shared/gti/client';

const product = (over = {}) => ({ code: 'P1', name: 'Arroz', quantity: 2, price: '1000.00', taxRate: '1.00', cabys: '2316100000100', taxCode: 1, taxRateCode: 2, unitCode: 1, isService: false, confirmed: true, active: true, ...over });
const complete = (): PreflightInput => ({
  secretPresent: true,
  emisor: { cedula_tipo: '01', cedula_numero: '204590239', razon_social: 'ERIC GERARDO VARGAS MOLINA', correo_electronico: 'a@example.invalid', ambiente: 'sandbox', gti_num_cuenta: '4423', gti_usuario: 'fixture-user' },
  supermarket: { name: 'Sucursal', active: true, gti_sucursal: 3, codigo_actividad: '4711.1' },
  register: { name: 'Caja 1', active: true, gti_terminal: 1 }, activeRegisters: 1, docType: 'TE', receptor: null,
  products: [product()], catalog: { total: 12, unclassified: [] }, openTest: null,
});
const failing = (i: PreflightInput) => evaluatePreflight(i).checks.filter(c => c.blocking && !c.ok).map(c => c.id);

describe('GTI test preflight', () => {
  it('is ready only with a complete setup and previews the exact document without a real number', () => {
    const r = evaluatePreflight(complete());
    expect(r.ready).toBe(true);
    expect(r.totals).toEqual({ subtotal: 2000, impuesto: 20, total: 2020 });
    const doc = (r.payload as any).Documentos[0];
    expect((r.payload as any).NumCuenta).toBe(4423);
    expect(doc.Encabezado).toMatchObject({ TipoDoc: 4, Sucursal: 3, Terminal: 1, CodigoActividad: '4711.1', NumeroFactura: PREVIEW_NUMERO, MedioPagos: [{ TipoMedioPago: '1', TotalMedioPago: 2020 }] });
    expect(doc.Encabezado.Receptor).toBeUndefined();
    expect(doc.Totales.TotalComprobante).toBe(2020);
  });
  it('reflects the real pending setup: no user, branch number, activity or terminal and no classified product', () => {
    const i = complete();
    i.emisor!.gti_usuario = null; i.supermarket = { name: 'Sucursal principal — pendiente confirmación GTI', active: true, gti_sucursal: null, codigo_actividad: null };
    i.register!.gti_terminal = null; i.products = []; i.catalog.unclassified = Array.from({ length: 12 }, (_, n) => ({ code: 'P' + n, name: 'x' }));
    const r = evaluatePreflight(i);
    expect(r.ready).toBe(false); expect(r.payload).toBeNull();
    expect(failing(i)).toEqual(['usuario', 'sucursal', 'actividad', 'terminal', 'productos', 'totales']);
  });
  it.each([
    ['missing secret', (i: PreflightInput) => { i.secretPresent = false; }, 'credencial'],
    ['non-sandbox environment', (i: PreflightInput) => { i.emisor!.ambiente = 'produccion'; }, 'ambiente'],
    ['invalid issuer id', (i: PreflightInput) => { i.emisor!.cedula_numero = '20459023'; }, 'emisor'],
    ['terminal zero is not a terminal', (i: PreflightInput) => { i.register!.gti_terminal = 0; }, 'terminal'],
    ['inactive register', (i: PreflightInput) => { i.register!.active = false; }, 'caja'],
    ['inactive branch', (i: PreflightInput) => { i.supermarket!.active = false; }, 'sucursal'],
    ['blank activity', (i: PreflightInput) => { i.supermarket!.codigo_actividad = '  '; }, 'actividad'],
    ['unconfirmed CABYS', (i: PreflightInput) => { i.products = [product({ confirmed: false })]; }, 'cabys'],
    ['rate that does not match its code', (i: PreflightInput) => { i.products = [product({ taxRate: '13.00' })]; }, 'tarifa'],
    ['unvalidated rate code 1 (no sujeto)', (i: PreflightInput) => { i.products = [product({ taxRateCode: 1, taxRate: '0' })]; }, 'tarifa'],
    ['missing unit', (i: PreflightInput) => { i.products = [product({ unitCode: null })]; }, 'unidad'],
    ['unresolved earlier test', (i: PreflightInput) => { i.openTest = { numero: 'SRE-PRB-TE-0000000001', status: 'UNKNOWN' }; }, 'sin_prueba_abierta'],
    ['FE without receiver', (i: PreflightInput) => { i.docType = 'FE'; }, 'receptor'],
  ])('blocks on %s', (_n, mutate, id) => {
    const i = complete(); mutate(i);
    const r = evaluatePreflight(i);
    expect(r.ready).toBe(false);
    expect(failing(i)).toContain(id);
  });
  it('previews an FE with the receiver inside Encabezado and no e-mail', () => {
    const i = complete(); i.docType = 'FE'; i.receptor = { tipoIdent: 2, identificacion: '3101357375', nombre: 'Receptor de prueba' };
    const r = evaluatePreflight(i);
    expect(r.ready).toBe(true);
    expect((r.payload as any).Documentos[0].Encabezado.Receptor).toEqual({ TipoIdent: 2, Identificacion: '3101357375', Nombre: 'Receptor de prueba' });
  });
  it('the exact first test (1 PRUEBA-ARROZ, 1000 + 1 %) totals 1010 with CABYS 2316100000100, rate code 2 and unit 1', () => {
    const i = complete(); i.products = [product({ quantity: 1, name: 'PRUEBA GTI — Arroz blanco fortificado (no vender)' })];
    const r = evaluatePreflight(i);
    expect(r.ready).toBe(true); expect(r.totals).toEqual({ subtotal: 1000, impuesto: 10, total: 1010 });
    const text = JSON.stringify(r.payload);
    expect(text).toContain('2316100000100'); expect((r.payload as any).Documentos[0].Totales.TotalComprobante).toBe(1010);
  });
  it('an unproven password only warns; it turns into a pass after GTI issued for the account', () => {
    const i = complete();
    expect(evaluatePreflight(i).checks.find(c => c.id === 'clave_validez')).toMatchObject({ ok: false, blocking: false });
    i.credentialProven = true;
    expect(evaluatePreflight(i).checks.find(c => c.id === 'clave_validez')).toMatchObject({ ok: true });
    i.secretPresent = false;
    expect(evaluatePreflight(i).checks.find(c => c.id === 'clave_validez')).toBeUndefined();
  });
  it('several unclassified inventory products warn but do not block a test of classified ones', () => {
    const i = complete(); i.catalog.unclassified = [{ code: 'X', name: 'Sin clasificar' }];
    const r = evaluatePreflight(i);
    expect(r.ready).toBe(true); expect(r.checks.find(c => c.id === 'catalogo')).toMatchObject({ ok: false, blocking: false });
  });
  it('rounds line tax like the database (half away from zero)', () => {
    expect(lineTotalsCents('1', '142.50', 8)).toEqual({ gross: 14250, tax: 1853 });
    expect(lineTotalsCents('2.000', '150.00', 8)).toEqual({ gross: 30000, tax: 3900 });
  });
});

describe('GTI service in use', () => {
  it('every call targets the REST JSON sandbox service, never the SOAP WSCargaFactura endpoint or production', async () => {
    const urls: string[] = [];
    const f = async (url: string) => { urls.push(url); return { status: 200, text: async () => '{}', arrayBuffer: async () => new ArrayBuffer(0), headers: { get: () => null } }; };
    const c = { numCuenta: '4423', usuario: 'u', clave: 'fixture-secret' };
    await gtiCargarDocumento(f, c, {}); await gtiEstadoHacienda(f, c, '1'); await gtiConsultaXmlEnviado(f, c, '1'); await gtiPdfEmision(f, c, '1');
    expect(GTI_SANDBOX_BASE).toBe('https://pruebas.gticr.com/AplicacionFEPruebas/ApiCargaFactura/api/Documentos');
    for (const u of urls) { expect(u.startsWith(GTI_SANDBOX_BASE + '/')).toBe(true); expect(u).not.toContain('WSCargaFactura'); }
  });
});
