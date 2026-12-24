// Pure builder for the GTI v4.4 CargarDocumento body. No Deno or browser APIs: it is unit-tested from src.
// Only fields validated against the GTI sandbox are produced.

export type DocType = "TE" | "FE" | "NC";

export interface FiscalLine {
  cabys: string | null;
  description: string;
  quantity: number | string;
  unitPrice: number | string;
  discountAmount: number | string;
  discountCode?: string | null;
  discountDetail?: string | null;
  taxCode: number | null;
  taxRateCode: number | null;
  taxPercent: number | string;
  unitCode: number | null;
  isService: boolean;
}

export interface FiscalPayment {
  gtiCode: string | null;
  amount: number | string;
}

export interface FiscalReceptor {
  tipoIdent: number;
  identificacion: string;
  nombre: string;
  correo?: string | null;
}

export interface FiscalReferencia {
  TipoDocRef: number;
  NumeroRef: string;
  AccionRef: number;
  RazonNota: string;
  FechaRef: string;
}

export interface FiscalDocumentInput {
  docType: DocType;
  numCuenta: string;
  sucursal: number;
  terminal: number;
  codigoActividad: string;
  numeroFactura: string;
  lines: FiscalLine[];
  payments: FiscalPayment[];
  receptor?: FiscalReceptor | null;
  referencia?: FiscalReferencia | null;
  /** Total stored with the sale; the builder refuses to produce a document that does not match it. */
  expectedTotal: number | string;
}

export class FiscalBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FiscalBuildError";
  }
}

const TIPO_DOC: Record<DocType, number> = { FE: 1, NC: 3, TE: 4 };
/** CodigoTarifa -> percentage in basis points. Codes 1 and 11 (no sujeto) are not validated in sandbox. */
export const TARIFA_BP: Record<number, number> = { 2: 100, 3: 200, 4: 400, 8: 1300, 9: 50, 10: 0 };
export const UNIT_CODES = [1, 2, 5, 100];
export const PAYMENT_CODES = ["1", "2", "3", "4", "5", "6", "7"];

const fail = (m: string): never => {
  throw new FiscalBuildError(m);
};

/** Parses a decimal into an integer scaled by 10^scale without floating point drift. */
export function toScaled(value: number | string, scale: number, label: string): number {
  const text = typeof value === "number" ? value.toFixed(scale + 3) : String(value).trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return fail(`${label}: número inválido`);
  const frac = (m[3] ?? "").padEnd(scale + 1, "0");
  let n = Number(m[2]) * 10 ** scale + Number(frac.slice(0, scale) || "0");
  if (Number(frac[scale]) >= 5) n += 1; // half away from zero, as Postgres round(numeric)
  if (!Number.isSafeInteger(n)) return fail(`${label}: número fuera de rango`);
  return m[1] === "-" ? -n : n;
}

/** Rounds a non-negative integer division half up. */
const divRound = (num: number, den: number) => Math.floor((num + den / 2) / den);
const money = (cents: number) => cents / 100;

export function buildGtiDocument(input: FiscalDocumentInput) {
  if (!/^\d{1,12}$/.test(input.numCuenta)) fail("Número de cuenta GTI inválido");
  if (!Number.isInteger(input.sucursal) || input.sucursal < 1) fail("Sucursal GTI sin configurar");
  if (!Number.isInteger(input.terminal) || input.terminal < 1) fail("Terminal GTI sin configurar");
  if (!input.codigoActividad) fail("Código de actividad sin configurar");
  if (!input.numeroFactura) fail("Falta el identificador interno");
  if (input.lines.length === 0) fail("El documento no tiene líneas");

  let gravada = 0, exenta = 0, descuento = 0, impuesto = 0;
  const Lineas = input.lines.map((l, i) => {
    const n = i + 1;
    if (!l.cabys || !/^\d{13}$/.test(l.cabys)) fail(`Línea ${n}: falta el código CABYS de 13 dígitos`);
    if (l.isService) fail(`Línea ${n}: las líneas de servicio aún no están validadas con GTI`);
    if (l.taxCode !== 1) fail(`Línea ${n}: código de impuesto no admitido`);
    if (l.taxRateCode == null || !(l.taxRateCode in TARIFA_BP)) fail(`Línea ${n}: tarifa de IVA sin clasificar o no validada con GTI`);
    if (l.unitCode == null || !UNIT_CODES.includes(l.unitCode)) fail(`Línea ${n}: unidad de medida GTI sin definir`);
    const bp = TARIFA_BP[l.taxRateCode as number];
    if (toScaled(l.taxPercent, 2, `Línea ${n} porcentaje`) !== bp) fail(`Línea ${n}: el porcentaje no coincide con la tarifa`);
    const qty = toScaled(l.quantity, 3, `Línea ${n} cantidad`);
    const price = toScaled(l.unitPrice, 2, `Línea ${n} precio`);
    const disc = toScaled(l.discountAmount, 2, `Línea ${n} descuento`);
    if (qty <= 0 || price < 0) fail(`Línea ${n}: cantidad o precio inválido`);
    const gross = divRound(qty * price, 1000);
    if (disc < 0 || disc > gross) fail(`Línea ${n}: descuento mayor que el monto de la línea`);
    const tax = divRound((gross - disc) * bp, 10000);
    if (l.taxRateCode === 10) exenta += gross; else gravada += gross;
    descuento += disc;
    impuesto += tax;
    const linea: Record<string, unknown> = {
      Codigo: l.cabys,
      Cantidad: qty / 1000,
      UnidadMedida: l.unitCode,
      Descripcion: l.description.slice(0, 200),
      PrecioUnitario: money(price),
    };
    if (disc > 0) {
      linea.MontoDescuento = money(disc);
      linea.CodigoDescuento = l.discountCode || "06";
      linea.DetalleDescuento = (l.discountDetail || "Descuento promocional").slice(0, 80);
    }
    linea.Impuestos = [{ CodigoImp: 1, CodigoTarifa: l.taxRateCode, MontoImp: money(tax), PorcentajeImp: bp / 100 }];
    return linea;
  });

  const venta = gravada + exenta;
  const neta = venta - descuento;
  const total = neta + impuesto;
  if (total !== toScaled(input.expectedTotal, 2, "Total de la venta")) fail("El total fiscal no coincide con el total de la venta");

  if (input.payments.length === 0) fail("El documento no tiene medios de pago");
  let pagado = 0;
  const MedioPagos = input.payments.map((p) => {
    if (!p.gtiCode || !PAYMENT_CODES.includes(p.gtiCode)) fail("Medio de pago sin código GTI válido");
    const amount = toScaled(p.amount, 2, "Monto de pago");
    if (amount <= 0) fail("Monto de pago inválido");
    pagado += amount;
    return { TipoMedioPago: String(p.gtiCode), TotalMedioPago: money(amount) };
  });
  if (pagado !== total) fail("Los medios de pago no suman el total del comprobante");

  const Encabezado: Record<string, unknown> = {
    TipoDoc: TIPO_DOC[input.docType],
    SituacionEnvio: 1,
    CantDeci: 2,
    Sucursal: input.sucursal,
    CodigoActividad: input.codigoActividad,
    Terminal: input.terminal,
    Moneda: 1,
    CondicionVenta: "01",
    NumeroFactura: input.numeroFactura,
  };
  const r = input.receptor;
  if (input.docType === "TE") {
    if (r) fail("El tiquete electrónico no lleva receptor");
  } else {
    if (!r) fail("Falta el receptor");
    const rr = r as FiscalReceptor;
    if (rr.tipoIdent !== 1 && rr.tipoIdent !== 2) fail("Tipo de identificación del receptor no admitido");
    if (!new RegExp(rr.tipoIdent === 1 ? "^\\d{9}$" : "^\\d{10}$").test(rr.identificacion)) fail("Identificación del receptor inválida");
    if (!rr.nombre?.trim()) fail("Falta el nombre del receptor");
    const receptor: Record<string, unknown> = { TipoIdent: rr.tipoIdent, Identificacion: rr.identificacion, Nombre: rr.nombre.trim() };
    if (rr.correo) receptor.Correo = rr.correo;
    Encabezado.Receptor = receptor;
  }
  Encabezado.MedioPagos = MedioPagos;

  const documento: Record<string, unknown> = { Encabezado, Lineas };
  if (input.docType === "NC") {
    const ref = input.referencia;
    if (!ref) fail("La nota de crédito requiere la referencia al documento original");
    const f = ref as FiscalReferencia;
    if (f.AccionRef !== 1) fail("Solo está validada la anulación total (AccionRef 1)");
    if (f.TipoDocRef !== 1) fail("Solo está validada la nota de crédito sobre factura electrónica");
    if (!/^\d{20}$|^\d{50}$/.test(f.NumeroRef)) fail("Referencia sin consecutivo o clave del original");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(f.FechaRef)) fail("Fecha de referencia inválida");
    if (!f.RazonNota?.trim()) fail("Falta el motivo de la nota de crédito");
    documento.Referencia = { TipoDocRef: f.TipoDocRef, NumeroRef: f.NumeroRef, AccionRef: f.AccionRef, RazonNota: f.RazonNota.trim(), FechaRef: f.FechaRef };
  } else if (input.referencia) {
    fail("Solo la nota de crédito lleva referencia");
  }
  documento.Totales = {
    TotalMercaGravada: money(gravada),
    TotalMercaExenta: money(exenta),
    TotalGravado: money(gravada),
    TotalExento: money(exenta),
    TotalVenta: money(venta),
    TotalDescuento: money(descuento),
    TotalVentaNeta: money(neta),
    TotalImpuesto: money(impuesto),
    TotalImpVenta: money(impuesto),
    TotalImpOtros: 0,
    TotalComprobante: money(total),
  };
  documento.Extra = { EsVersion4_4: true };

  return { NumCuenta: Number(input.numCuenta), Documentos: [documento] };
}
