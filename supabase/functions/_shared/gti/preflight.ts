// Pure preflight for the admin "Prueba GTI" flow. No Deno or browser APIs: it is unit-tested from src.
// Every missing value blocks the send; nothing is defaulted or inferred.
import { buildGtiDocument, FiscalBuildError, TARIFA_BP, toScaled, UNIT_CODES, type FiscalLine } from "./payload.ts";

export interface PreflightProduct {
  code: string; name: string; quantity: number | string; price: number | string; taxRate: number | string;
  cabys: string | null; taxCode: number | null; taxRateCode: number | null; unitCode: number | null;
  isService: boolean; confirmed: boolean; active: boolean;
}
export interface PreflightInput {
  secretPresent: boolean;
  /** True once GTI issued a document for this account from the app; until then the stored password is unproven. */
  credentialProven?: boolean;
  emisor: { cedula_tipo: string | null; cedula_numero: string | null; razon_social: string | null; correo_electronico: string | null; ambiente: string | null; gti_num_cuenta: string | null; gti_usuario: string | null } | null;
  supermarket: { name: string; active: boolean; gti_sucursal: number | null; codigo_actividad: string | null } | null;
  register: { name: string; active: boolean; gti_terminal: number | null } | null;
  activeRegisters: number;
  docType: "TE" | "FE";
  receptor?: { tipoIdent: number; identificacion: string; nombre: string } | null;
  products: PreflightProduct[];
  catalog: { total: number; unclassified: { code: string; name: string }[] };
  openTest: { numero: string; status: string } | null;
}
export interface PreflightCheck { id: string; label: string; ok: boolean; blocking: boolean; detail: string; fix?: string; }
export interface PreflightResult {
  checks: PreflightCheck[]; ready: boolean; payload: unknown | null; buildError: string | null;
  totals: { subtotal: number; impuesto: number; total: number } | null;
}

export const PREVIEW_NUMERO = "SRE-PRB-(se asigna al enviar)";
const divRound = (num: number, den: number) => Math.floor((num + den / 2) / den);

/** Same integer arithmetic as the document builder: gross per line, then tax per line. */
export function lineTotalsCents(quantity: number | string, price: number | string, taxRateCode: number): { gross: number; tax: number } {
  const gross = divRound(toScaled(quantity, 3, "Cantidad") * toScaled(price, 2, "Precio"), 1000);
  return { gross, tax: divRound(gross * TARIFA_BP[taxRateCode], 10000) };
}

export function evaluatePreflight(i: PreflightInput): PreflightResult {
  const checks: PreflightCheck[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string, fix?: string, blocking = true) => checks.push({ id, label, ok, blocking, detail, fix: ok ? undefined : fix });

  add("protocolo", "Servicio de GTI", true, "REST JSON «ApiCargaFactura/api/Documentos» del ambiente de pruebas. El servicio XML/SOAP «WSCargaFactura» es otro servicio y no se usa.", undefined, false);
  const e = i.emisor;
  add("ambiente", "Ambiente", !!e && e.ambiente === "sandbox", e ? (e.ambiente === "sandbox" ? "Solo pruebas (sandbox)" : "El ambiente no es de pruebas") : "No hay emisor configurado", "/emisor");
  add("credencial", "Clave de GTI de pruebas", i.secretPresent, i.secretPresent ? "Guardada como secreto del servidor (no se muestra)" : "Falta guardar GTI_SANDBOX_CLAVE en los secretos del proyecto", "secrets");
  const cuentaOk = !!e?.gti_num_cuenta && /^\d{1,12}$/.test(e.gti_num_cuenta);
  add("cuenta", "Cuenta GTI", cuentaOk, cuentaOk ? `Cuenta ${e!.gti_num_cuenta}` : "Falta el número de cuenta GTI", "/emisor");
  const usuarioOk = !!e?.gti_usuario?.trim();
  add("usuario", "Usuario GTI de pruebas", usuarioOk, usuarioOk ? `Usuario ${e!.gti_usuario!.trim()}` : "Falta el usuario de GTI del ambiente de pruebas", "/emisor");
  if (i.secretPresent && cuentaOk && usuarioOk) {
    add("clave_validez", "Validez de la clave", !!i.credentialProven, i.credentialProven
      ? `GTI ya emitió un documento de la cuenta ${e!.gti_num_cuenta} enviado desde la app`
      : `Todavía sin comprobar: GTI valida la clave de la cuenta ${e!.gti_num_cuenta} y el usuario ${e!.gti_usuario!.trim()} recién en el primer envío. Si la rechaza, la prueba queda con error (no se emite) y hay que actualizar GTI_SANDBOX_CLAVE en los secretos del proyecto.`, undefined, false);
  }
  const cedOk = !!e && !!e.cedula_numero && new RegExp(e.cedula_tipo === "01" ? "^\\d{9}$" : e.cedula_tipo === "02" ? "^\\d{10}$" : "^$").test(e.cedula_numero);
  const emisorOk = cedOk && !!e?.razon_social?.trim() && !!e?.correo_electronico?.trim();
  add("emisor", "Datos del emisor", emisorOk, emisorOk ? `${e!.razon_social} · ${e!.cedula_numero}` : "Complete identificación, razón social y correo del emisor", "/emisor");

  const s = i.supermarket;
  const sucOk = !!s && s.active && Number.isInteger(s.gti_sucursal) && (s.gti_sucursal as number) >= 1;
  add("sucursal", "Número de sucursal GTI", sucOk, !s ? "No hay sucursal" : !s.active ? "La sucursal está inactiva" : sucOk ? `${s.name} · sucursal ${s.gti_sucursal}` : `«${s.name}» no tiene el número de sucursal que asignó GTI`, "/supermarkets");
  const actOk = !!s?.codigo_actividad?.trim();
  add("actividad", "Actividad económica", actOk, actOk ? `Código ${s!.codigo_actividad}` : "Falta el código de actividad económica registrado en Hacienda", "/supermarkets");
  const r = i.register;
  const cajaOk = !!r && r.active;
  add("caja", "Caja", cajaOk, !r ? (i.activeRegisters > 1 ? "Elija la caja de la prueba" : "No hay una caja activa") : cajaOk ? r.name : `${r.name} está inactiva`, "/supermarkets");
  const termOk = cajaOk && Number.isInteger(r!.gti_terminal) && (r!.gti_terminal as number) >= 1;
  add("terminal", "Terminal GTI de la caja", termOk, termOk ? `Terminal ${r!.gti_terminal}` : "Falta el número de terminal que asignó GTI para la caja", "/supermarkets");

  const ps = i.products;
  const bad = (f: (p: PreflightProduct) => boolean) => ps.filter(f).map((p) => p.name).join(", ");
  add("productos", "Productos de la prueba", ps.length > 0 && ps.every((p) => p.active), ps.length === 0 ? "Elija al menos un producto clasificado" : ps.every((p) => p.active) ? `${ps.length} línea(s)` : `Inactivos: ${bad((p) => !p.active)}`, "/products");
  if (ps.length > 0) {
    const noCabys = bad((p) => !p.cabys || !/^\d{13}$/.test(p.cabys) || !p.confirmed);
    add("cabys", "CABYS", !noCabys, noCabys ? `Sin código CABYS confirmado: ${noCabys}` : "Todas las líneas tienen CABYS de 13 dígitos confirmado", "/products");
    const noTax = bad((p) => p.taxCode !== 1 || p.taxRateCode == null || !(p.taxRateCode in TARIFA_BP) || toScaledSafe(p.taxRate) !== TARIFA_BP[p.taxRateCode]);
    add("tarifa", "Tarifa de IVA", !noTax, noTax ? `Tarifa sin confirmar o no validada con GTI: ${noTax}` : "Todas las líneas tienen tarifa validada", "/products");
    const noUnit = bad((p) => p.unitCode == null || !UNIT_CODES.includes(p.unitCode) || p.isService);
    add("unidad", "Unidad de medida", !noUnit, noUnit ? `Unidad fiscal sin definir o servicio no validado: ${noUnit}` : "Todas las líneas tienen unidad fiscal", "/products");
  }
  const rc = i.receptor;
  if (i.docType === "TE") add("receptor", "Receptor", true, "El tiquete electrónico no lleva receptor");
  else {
    const ok = !!rc && (rc.tipoIdent === 1 || rc.tipoIdent === 2) && new RegExp(rc.tipoIdent === 1 ? "^\\d{9}$" : "^\\d{10}$").test(rc.identificacion) && !!rc.nombre.trim();
    add("receptor", "Receptor", ok, ok ? `${rc!.nombre} · ${rc!.identificacion} (sin correo: no se envía a terceros en pruebas)` : "Indique tipo, identificación (física 9 dígitos, jurídica 10) y nombre del receptor");
  }
  add("sin_prueba_abierta", "Sin pruebas sin resolver", !i.openTest, i.openTest ? `La prueba ${i.openTest.numero} sigue sin resolver; resuélvala antes de crear otra` : "No hay otra prueba pendiente o indeterminada", "/electronic-documents");
  const un = i.catalog.unclassified;
  add("catalogo", "Productos del inventario", un.length === 0, un.length === 0 ? `${i.catalog.total} productos clasificados` : `${un.length} de ${i.catalog.total} productos sin clasificación fiscal (no bloquea la prueba; sí bloquea su venta con emisión)`, "/products", false);

  let payload: unknown | null = null, buildError: string | null = null, totals: PreflightResult["totals"] = null;
  const before = checks.filter((c) => c.blocking && !c.ok && c.id !== "credencial" && c.id !== "usuario" && c.id !== "sin_prueba_abierta");
  if (before.length === 0) {
    try {
      let gross = 0, tax = 0;
      const lines: FiscalLine[] = ps.map((p) => {
        const t = lineTotalsCents(p.quantity, p.price, p.taxRateCode as number); gross += t.gross; tax += t.tax;
        return { cabys: p.cabys, description: p.name, quantity: p.quantity, unitPrice: p.price, discountAmount: 0, taxCode: p.taxCode, taxRateCode: p.taxRateCode, taxPercent: p.taxRate, unitCode: p.unitCode, isService: p.isService };
      });
      const total = (gross + tax) / 100;
      payload = buildGtiDocument({
        docType: i.docType, numCuenta: e!.gti_num_cuenta!, sucursal: s!.gti_sucursal!, terminal: r!.gti_terminal!, codigoActividad: s!.codigo_actividad!.trim(),
        numeroFactura: PREVIEW_NUMERO, lines, payments: [{ gtiCode: "1", amount: total.toFixed(2) }], expectedTotal: total.toFixed(2),
        receptor: i.docType === "FE" ? { tipoIdent: rc!.tipoIdent, identificacion: rc!.identificacion, nombre: rc!.nombre } : null,
      });
      totals = { subtotal: gross / 100, impuesto: tax / 100, total };
    } catch (err) {
      buildError = err instanceof FiscalBuildError ? err.message : "No se pudo armar el documento";
    }
    add("totales", "Totales y pago", !buildError, buildError ?? `Subtotal ₡${totals!.subtotal.toFixed(2)} + IVA ₡${totals!.impuesto.toFixed(2)} = ₡${totals!.total.toFixed(2)}; pago en efectivo por el total`);
  } else {
    add("totales", "Totales y pago", false, "Se calculan cuando lo anterior esté completo");
  }
  return { checks, ready: checks.every((c) => c.ok || !c.blocking), payload, buildError, totals };
}

function toScaledSafe(v: number | string): number { try { return toScaled(v, 2, "Porcentaje"); } catch { return -1; } }
