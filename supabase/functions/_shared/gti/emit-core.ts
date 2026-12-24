// Pure emission orchestration with injected dependencies, so claim/idempotency rules are unit-tested without GTI.
import { buildGtiDocument, FiscalBuildError, type FiscalDocumentInput } from "./payload.ts";
import { interpretCargarDocumento, parseJsonPreservingDigits, type EmitInterpretation, type RawGtiResult } from "./response.ts";
import { redactDeep } from "./sanitize.ts";

export interface ClaimedComprobante {
  id: string;
  numero_factura_interno: string;
  lock_token: string;
  request_fiscal: unknown | null;
}

export interface LogEntry {
  comprobante_id: string;
  accion: string;
  estado_resultado?: string | null;
  mensaje?: string | null;
  actor_id?: string | null;
  request_payload?: unknown;
  response_payload?: unknown;
  http_status?: number | null;
  started_at?: string;
  finished_at?: string;
  gti_num_carga?: string | null;
  gti_estado?: string | null;
  gti_error?: string | null;
  gti_fecha?: string | null;
  respuestas?: unknown;
  status_before?: string | null;
  status_after?: string | null;
}

export interface EmitDeps {
  /** Atomically moves PENDING -> PROCESSING; returns null when another caller holds or finished it. */
  claim(id: string, actorId: string): Promise<ClaimedComprobante | null>;
  loadFiscalInput(c: ClaimedComprobante): Promise<FiscalDocumentInput>;
  saveRequest(c: ClaimedComprobante, payload: unknown): Promise<void>;
  log(entry: LogEntry): Promise<void>;
  /** Applies the final state only while the caller still holds the lock token. */
  finish(c: ClaimedComprobante, patch: Record<string, unknown>): Promise<void>;
  send(payload: unknown): Promise<RawGtiResult>;
  now(): string;
}

export interface EmitResult {
  claimed: boolean;
  sent: boolean;
  status: "PENDING" | "ISSUED" | "ERROR" | "UNKNOWN" | null;
  reason: string;
  interpretation?: EmitInterpretation;
}

export async function runEmission(deps: EmitDeps, comprobanteId: string, actorId: string): Promise<EmitResult> {
  const c = await deps.claim(comprobanteId, actorId);
  if (!c) return { claimed: false, sent: false, status: null, reason: "El comprobante ya fue tomado o procesado por otra operación" };

  let payload = c.request_fiscal;
  if (!payload) {
    try {
      payload = buildGtiDocument(await deps.loadFiscalInput(c));
    } catch (e) {
      const reason = e instanceof FiscalBuildError ? e.message : "No se pudo preparar el documento fiscal";
      await deps.finish(c, { status: "ERROR", gti_error: reason, locked_at: null, lock_token: null });
      await deps.log({ comprobante_id: c.id, accion: "BUILD_ERROR", estado_resultado: "ERROR", mensaje: reason, actor_id: actorId, status_before: "PROCESSING", status_after: "ERROR" });
      return { claimed: true, sent: false, status: "ERROR", reason };
    }
  }

  const started = deps.now();
  try {
    if (!c.request_fiscal) await deps.saveRequest(c, payload);
    // The attempt is recorded durably before anything leaves the server.
    await deps.log({ comprobante_id: c.id, accion: "EMIT_REQUEST", actor_id: actorId, request_payload: redactDeep(payload), started_at: started, status_before: "PROCESSING" });
  } catch {
    await deps.finish(c, { status: "PENDING", locked_at: null, lock_token: null });
    return { claimed: true, sent: false, status: "PENDING", reason: "No se pudo registrar el intento; no se envió nada a GTI" };
  }

  const raw = await deps.send(payload);
  const it = interpretCargarDocumento(raw, c.numero_factura_interno);
  let parsed: unknown = null;
  try { parsed = raw.bodyText ? parseJsonPreservingDigits(raw.bodyText) : null; } catch { parsed = raw.bodyText ? { raw: raw.bodyText.slice(0, 20000) } : null; }
  const response = redactDeep(parsed);

  const patch: Record<string, unknown> = {
    status: it.outcome,
    gti_respuesta: response,
    gti_num_carga: it.numCarga, gti_estado: it.estado, gti_error: it.outcome === "ISSUED" ? it.error : (it.error ?? it.reason),
    gti_fecha: it.fecha, gti_codigo: it.codigo, gti_detalle: it.detalle, gti_num_doc: it.numDoc,
    gti_id_documento: it.idDocumento, gti_num_interno: it.numInterno,
    needs_admin_review: it.outcome === "UNKNOWN",
    locked_at: null, lock_token: null,
  };
  if (it.outcome === "ISSUED") {
    patch.consecutivo_gti = it.consecutivo;
    if (it.claveNumerica) patch.clave_numerica = it.claveNumerica;
    patch.issued_at = deps.now();
  }
  const entry: LogEntry = {
    comprobante_id: c.id, accion: "EMIT_RESPONSE", estado_resultado: it.outcome, mensaje: it.reason, actor_id: actorId,
    response_payload: response, http_status: raw.httpStatus, started_at: started, finished_at: deps.now(),
    gti_num_carga: it.numCarga, gti_estado: it.estado, gti_error: it.error, gti_fecha: it.fecha, respuestas: redactDeep(it.respuestas),
    status_before: "PROCESSING", status_after: it.outcome,
  };
  // Log first: if the state update fails the row stays PROCESSING and is later treated as UNKNOWN, never resent.
  await deps.log(entry);
  await deps.finish(c, patch);
  return { claimed: true, sent: true, status: it.outcome, reason: it.reason, interpretation: it };
}
