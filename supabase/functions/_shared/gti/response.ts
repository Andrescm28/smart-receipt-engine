// Pure interpretation of GTI responses. Unknown shapes or codes are never promoted to success.

export type EmitOutcome = "ISSUED" | "ERROR" | "UNKNOWN";

export interface EmitInterpretation {
  outcome: EmitOutcome;
  reason: string;
  numCarga: string | null;
  estado: string | null;
  error: string | null;
  fecha: string | null;
  respuestas: unknown[] | null;
  codigo: string | null;
  detalle: string | null;
  numDoc: string | null;
  idDocumento: string | null;
  numInterno: string | null;
  consecutivo: string | null;
  claveNumerica: string | null;
}

/** Quotes long digit runs so 20/50-digit identifiers survive JSON.parse without losing precision. */
export function parseJsonPreservingDigits(text: string): unknown {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === "\\") { out += text[++i] ?? ""; continue; }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch >= "0" && ch <= "9") {
      let j = i;
      while (j < text.length && text[j] >= "0" && text[j] <= "9") j++;
      const run = text.slice(i, j);
      const next = text[j];
      const prev = out[out.length - 1];
      const plainInteger = next !== "." && next !== "e" && next !== "E" && prev !== "." && prev !== "-" && !(prev >= "0" && prev <= "9");
      out += plainInteger && run.length >= 16 ? `"${run}"` : run;
      i = j - 1;
      continue;
    }
    out += ch;
  }
  return JSON.parse(out);
}

const str = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));

export interface RawGtiResult {
  httpStatus: number | null;
  bodyText: string | null;
  timedOut: boolean;
  networkError: string | null;
}

export function interpretCargarDocumento(raw: RawGtiResult, numeroFactura: string): EmitInterpretation {
  const base: EmitInterpretation = {
    outcome: "UNKNOWN", reason: "", numCarga: null, estado: null, error: null, fecha: null, respuestas: null,
    codigo: null, detalle: null, numDoc: null, idDocumento: null, numInterno: null, consecutivo: null, claveNumerica: null,
  };
  if (raw.timedOut) return { ...base, reason: "Tiempo de espera agotado: no se sabe si GTI recibió el documento" };
  if (raw.networkError || raw.httpStatus === null) return { ...base, reason: "Fallo de red: resultado indeterminado" };

  let body: unknown = null;
  try { body = raw.bodyText ? parseJsonPreservingDigits(raw.bodyText) : null; } catch { body = null; }
  const obj = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const respuestas = obj && Array.isArray(obj.Respuestas) ? (obj.Respuestas as unknown[]) : null;
  const head = { numCarga: str(obj?.NumCarga), estado: str(obj?.Estado), error: str(obj?.Error), fecha: str(obj?.Fecha), respuestas };

  if (!respuestas || respuestas.length === 0) {
    // A definite client-side rejection means GTI did not process the document.
    if ([400, 401, 403, 404].includes(raw.httpStatus)) {
      return { ...base, ...head, outcome: "ERROR", reason: `GTI rechazó la solicitud (HTTP ${raw.httpStatus}) sin procesar el documento` };
    }
    return { ...base, ...head, reason: `Respuesta HTTP ${raw.httpStatus} sin resultado del documento` };
  }
  const items = respuestas.filter((r) => r && typeof r === "object") as Record<string, unknown>[];
  const match = items.find((r) => str(r.NumInterno) === numeroFactura || str(r.NumDoc) === numeroFactura) ?? (items.length === 1 ? items[0] : null);
  if (!match) return { ...base, ...head, reason: "La respuesta no identifica este documento" };

  const fields = {
    codigo: str(match.Codigo), detalle: str(match.Detalle), numDoc: str(match.NumDoc), idDocumento: str(match.IdDocumento),
    numInterno: str(match.NumInterno), consecutivo: str(match.Consecutivo), claveNumerica: str(match.ClaveNumerica),
  };
  const lineError = str(match.Error);
  const merged = { ...base, ...head, ...fields, error: lineError ?? head.error };
  if (fields.codigo === null) return { ...merged, reason: "La respuesta no trae código de resultado" };
  if (fields.codigo === "0") {
    if (!fields.consecutivo || !/^\d{20}$/.test(fields.consecutivo)) {
      return { ...merged, consecutivo: null, claveNumerica: null, reason: "Código 0 sin consecutivo válido de 20 dígitos" };
    }
    const clave = fields.claveNumerica && /^\d{50}$/.test(fields.claveNumerica) ? fields.claveNumerica : null;
    return { ...merged, claveNumerica: clave, outcome: "ISSUED", reason: "GTI emitió el documento (código 0)" };
  }
  return { ...merged, consecutivo: null, claveNumerica: null, outcome: "UNKNOWN", reason: `GTI devolvió el código ${fields.codigo}; conservar respuesta y conciliar` };
}

export interface ConsultaInterpretation { found: boolean; consecutivo: string | null; cantConsultas: string | null; }

export function interpretConsultaDocumento(bodyText: string | null): ConsultaInterpretation {
  let body: unknown = null;
  try { body = bodyText ? parseJsonPreservingDigits(bodyText) : null; } catch { body = null; }
  const rows = Array.isArray(body) ? (body as Record<string, unknown>[]) : [];
  const hit = rows.find((r) => r && String(r.Estado) === "1" && /^\d{20}$/.test(String(r.NumeroConsecutivo ?? "")));
  return { found: !!hit, consecutivo: hit ? String(hit.NumeroConsecutivo) : null, cantConsultas: hit ? str(hit.CantConsultas) : null };
}

export type HaciendaOutcome = "ACCEPTED" | "REJECTED" | "PENDING" | "UNRECOGNIZED";

/** Only an explicit "aceptado"/"rechazado" value is treated as confirmed; code 101 is pending; anything else stays raw. */
export function interpretEstadoHacienda(bodyText: string | null): { outcome: HaciendaOutcome; label: string | null } {
  let body: unknown = null;
  try { body = bodyText ? parseJsonPreservingDigits(bodyText) : null; } catch { body = null; }
  const obj = Array.isArray(body) ? body[0] : body;
  if (!obj || typeof obj !== "object") return { outcome: "UNRECOGNIZED", label: null };
  const rec = obj as Record<string, unknown>;
  const codigo = str(rec.Codigo);
  const values = [rec.EstadoHacienda, rec.Estado, rec["ind-estado"]].filter((v) => typeof v === "string").map((v) => (v as string).trim().toLowerCase());
  if (codigo === "101") return { outcome: "PENDING", label: "101" };
  if (values.includes("aceptado")) return { outcome: "ACCEPTED", label: codigo ?? "aceptado" };
  if (values.includes("rechazado")) return { outcome: "REJECTED", label: codigo ?? "rechazado" };
  return { outcome: "UNRECOGNIZED", label: codigo };
}

/** Returns XML text only when the body, or one of its top-level string fields, is XML (plain or base64). */
export function extractXml(bodyText: string | null, decodeBase64: (s: string) => string | null): string | null {
  if (!bodyText) return null;
  const t = bodyText.trim();
  if (t.startsWith("<")) return t;
  let body: unknown = null;
  try { body = JSON.parse(t); } catch { return null; }
  const candidates = typeof body === "string" ? [body] : body && typeof body === "object"
    ? Object.values(Array.isArray(body) ? (body[0] ?? {}) : body).filter((v) => typeof v === "string") as string[] : [];
  for (const c of candidates) {
    const s = c.trim();
    if (s.startsWith("<")) return s;
    if (s.length > 40 && /^[A-Za-z0-9+/=\r\n]+$/.test(s)) {
      const d = decodeBase64(s);
      if (d && d.trim().startsWith("<")) return d.trim();
    }
  }
  return null;
}

/** Original fiscal date from the signed XML, never a guessed local send time. */
export function extractFiscalEmissionDate(xml: string): string | null {
  const match = /<(?:[A-Za-z_][\w.-]*:)?FechaEmision(?:\s[^>]*)?>\s*([^<]+)\s*<\/(?:[A-Za-z_][\w.-]*:)?FechaEmision>/.exec(xml);
  const value = match?.[1].trim();
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
