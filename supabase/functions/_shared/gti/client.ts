// GTI HTTP client. The base URL is a fixed sandbox allowlist; fetch is injected so tests never reach GTI.
import { redactText, redactUrl } from "./sanitize.ts";
import type { RawGtiResult } from "./response.ts";

export const GTI_SANDBOX_BASE = "https://pruebas.gticr.com/AplicacionFEPruebas/ApiCargaFactura/api/Documentos";
const ALLOWED_BASES = [GTI_SANDBOX_BASE];

export interface GtiCredentials { numCuenta: string; usuario: string; clave: string; }
export type FetchLike = (url: string, init: { method: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ status: number; text(): Promise<string>; arrayBuffer?: () => Promise<ArrayBuffer>; headers?: { get(n: string): string | null } }>;

export interface GtiCallResult extends RawGtiResult { redactedUrl: string; bytes?: Uint8Array | null; contentType?: string | null; }

function endpoint(path: string, params: Record<string, string>): string {
  const base = GTI_SANDBOX_BASE;
  if (!ALLOWED_BASES.includes(base)) throw new Error("GTI base URL not allowed");
  const u = new URL(`${base}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

async function call(fetchImpl: FetchLike, url: string, init: { method: string; headers?: Record<string, string>; body?: string }, clave: string, timeoutMs: number, binary = false): Promise<GtiCallResult> {
  const redactedUrl = redactUrl(url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: ctrl.signal });
    if (binary && res.arrayBuffer) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      const contentType = res.headers?.get("content-type") ?? null;
      const isPdf = bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
      const text = isPdf ? null : redactText(new TextDecoder().decode(bytes).slice(0, 4000), clave);
      return { httpStatus: res.status, bodyText: text, timedOut: false, networkError: null, redactedUrl, bytes: isPdf ? bytes : null, contentType };
    }
    const text = await res.text();
    return { httpStatus: res.status, bodyText: redactText(text, clave), timedOut: false, networkError: null, redactedUrl };
  } catch (e) {
    const aborted = ctrl.signal.aborted;
    const msg = redactText(e instanceof Error ? e.message : String(e), clave);
    return { httpStatus: null, bodyText: null, timedOut: aborted, networkError: aborted ? null : msg, redactedUrl };
  } finally {
    clearTimeout(timer);
  }
}

export function gtiCargarDocumento(fetchImpl: FetchLike, c: GtiCredentials, payload: unknown, timeoutMs = 25000) {
  const url = endpoint("CargarDocumento", { pNumCuenta: c.numCuenta, pUsuario: c.usuario, pClave: c.clave });
  return call(fetchImpl, url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }, c.clave, timeoutMs);
}

export function gtiConsultaDocumento(fetchImpl: FetchLike, c: GtiCredentials, tipoDoc: number, numFactura: string, timeoutMs = 20000) {
  const url = endpoint("ConsultaDocumento", {});
  return call(fetchImpl, url, { method: "GET", headers: { pNumCuenta: c.numCuenta, pUsuario: c.usuario, pClave: c.clave, pTipoDoc: String(tipoDoc), pNumFactura: numFactura } }, c.clave, timeoutMs);
}

export function gtiEstadoHacienda(fetchImpl: FetchLike, c: GtiCredentials, consecutivo: string, timeoutMs = 20000) {
  const url = endpoint("EstadoHacienda", { pNumCuenta: c.numCuenta, pUsuario: c.usuario, pClave: c.clave, pConsecutivo: consecutivo });
  return call(fetchImpl, url, { method: "POST" }, c.clave, timeoutMs);
}

export function gtiConsultaXmlEnviado(fetchImpl: FetchLike, c: GtiCredentials, consecutivo: string, timeoutMs = 20000) {
  const url = endpoint("ConsultaXMLEnviado", { pNumCuenta: c.numCuenta, pUsuario: c.usuario, pClave: c.clave, pConsecutivo: consecutivo });
  return call(fetchImpl, url, { method: "POST" }, c.clave, timeoutMs);
}

export function gtiPdfEmision(fetchImpl: FetchLike, c: GtiCredentials, consecutivo: string, timeoutMs = 20000) {
  const url = endpoint("ObtenerBytesPdfEmision", { numCuenta: c.numCuenta, consecutivo, usuario: c.usuario, clave: c.clave });
  return call(fetchImpl, url, { method: "GET" }, c.clave, timeoutMs, true);
}
