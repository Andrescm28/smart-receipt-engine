// Deno-side wiring shared by the GTI edge functions: caller verification, config, and database adapters.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import type { FiscalDocumentInput } from "./payload.ts";
import type { ClaimedComprobante, EmitDeps, LogEntry } from "./emit-core.ts";
import { gtiCargarDocumento, type FetchLike, type GtiCredentials } from "./client.ts";

export const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

export interface Caller { userId: string; roles: string[]; isAdmin: boolean; admin: SupabaseClient; }

/** Verifies the caller's session and roles with the caller's own client before any service-role access. */
export async function authenticate(req: Request): Promise<Caller | Response> {
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "No autorizado" }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data.user) return json({ error: "No autorizado" }, 401);
  const { data: roleRows, error: roleErr } = await userClient.from("user_roles").select("role").eq("user_id", data.user.id);
  if (roleErr) return json({ error: "No se pudieron verificar los permisos" }, 403);
  const roles = (roleRows ?? []).map((r: { role: string }) => r.role);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return { userId: data.user.id, roles, isAdmin: roles.includes("admin"), admin };
}

export interface GtiGate { creds: GtiCredentials; }

/** GTI is reachable only when the admin enabled emission and the backend secret exists. */
/** `integrationTest` is the one admin-confirmed exception to the emission switch; every other requirement still applies. */
export async function gtiGate(admin: SupabaseClient, numCuenta?: string | null, opts: { integrationTest?: boolean } = {}): Promise<GtiGate | Response> {
  const { data: cfg } = await admin.from("emisor_config").select("emision_habilitada, gti_num_cuenta, gti_usuario, ambiente").limit(1).maybeSingle();
  if (!cfg || (!cfg.emision_habilitada && !opts.integrationTest)) return json({ error: "La emisión con GTI está apagada", code: "emission_disabled" }, 409);
  if (cfg.ambiente !== "sandbox") return json({ error: "Solo se permite el ambiente de pruebas", code: "environment" }, 409);
  const clave = Deno.env.get("GTI_SANDBOX_CLAVE");
  if (!clave) return json({ error: "Falta guardar la clave de GTI como secreto del backend", code: "missing_secret" }, 409);
  const cuenta = numCuenta || cfg.gti_num_cuenta;
  if (!cuenta || !cfg.gti_usuario) return json({ error: "Falta la cuenta o el usuario de GTI", code: "missing_config" }, 409);
  return { creds: { numCuenta: cuenta, usuario: cfg.gti_usuario, clave } };
}

export const denoFetch: FetchLike = (url, init) => fetch(url, init);

export async function writeLog(admin: SupabaseClient, entry: LogEntry) {
  const { error } = await admin.from("comprobantes_logs").insert(entry);
  if (error) throw new Error("No se pudo registrar el historial");
}

export async function loadFiscalInput(admin: SupabaseClient, c: ClaimedComprobante): Promise<FiscalDocumentInput> {
  const { data: comp, error } = await admin.from("comprobantes_electronicos")
    .select("doc_type, invoice_id, is_integration_test, fiscal_input, gti_num_cuenta, gti_sucursal, gti_terminal, codigo_actividad, numero_factura_interno, total, receptor_tipo_id, receptor_identificacion, receptor_nombre, receptor_correo, referencia")
    .eq("id", c.id).single();
  if (error || !comp) throw new Error("Comprobante no encontrado");
  const head = {
    docType: comp.doc_type, numCuenta: String(comp.gti_num_cuenta ?? ""), sucursal: comp.gti_sucursal, terminal: comp.gti_terminal,
    codigoActividad: comp.codigo_actividad, numeroFactura: comp.numero_factura_interno, expectedTotal: String(comp.total),
    receptor: comp.doc_type === "TE" ? null : {
      tipoIdent: Number(comp.receptor_tipo_id), identificacion: comp.receptor_identificacion ?? "",
      nombre: comp.receptor_nombre ?? "", correo: comp.receptor_correo,
    },
  };
  if (comp.is_integration_test) {
    // Isolated test document: lines and payment come from its own immutable snapshot, never from a sale.
    const snap = comp.fiscal_input as { lines?: FiscalDocumentInput["lines"]; payments?: FiscalDocumentInput["payments"] } | null;
    if (!snap || !Array.isArray(snap.lines) || !Array.isArray(snap.payments)) throw new Error("La prueba no tiene líneas guardadas");
    return { ...head, lines: snap.lines, payments: snap.payments, referencia: null };
  }
  if (!comp.invoice_id) throw new Error("El comprobante no tiene una venta asociada");
  const [{ data: items, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
    admin.from("invoice_items").select("line_number, product_name, quantity, unit_price, discount_amount, discount_code, discount_detail, cabys_code, tax_code, tax_rate_code, tax_rate, gti_unit_code, is_service, id")
      .eq("invoice_id", comp.invoice_id).order("line_number", { ascending: true }).order("id", { ascending: true }),
    admin.from("payment_details").select("gti_code, amount, id").eq("invoice_id", comp.invoice_id).order("id", { ascending: true }),
  ]);
  if (e1 || e2) throw new Error("No se pudieron leer las líneas o los pagos");
  return {
    ...head,
    lines: (items ?? []).map((i) => ({
      cabys: i.cabys_code, description: i.product_name, quantity: String(i.quantity), unitPrice: String(i.unit_price),
      discountAmount: String(i.discount_amount ?? 0), discountCode: i.discount_code, discountDetail: i.discount_detail,
      taxCode: i.tax_code, taxRateCode: i.tax_rate_code, taxPercent: String(i.tax_rate), unitCode: i.gti_unit_code, isService: i.is_service,
    })),
    payments: (pays ?? []).map((p) => ({ gtiCode: p.gti_code, amount: String(p.amount) })),
    referencia: comp.doc_type === "NC" ? comp.referencia : null,
  };
}

export function makeEmitDeps(admin: SupabaseClient, creds: GtiCredentials): EmitDeps {
  return {
    async claim(id, actorId) {
      const { data, error } = await admin.rpc("fiscal_claim", { p_comprobante_id: id, p_actor: actorId });
      if (error) throw new Error("No se pudo tomar el comprobante");
      const row = Array.isArray(data) ? data[0] : data;
      return row ? { id: row.id, numero_factura_interno: row.numero_factura_interno, lock_token: row.lock_token, request_fiscal: row.request_fiscal } : null;
    },
    loadFiscalInput: (c) => loadFiscalInput(admin, c),
    async saveRequest(c, payload) {
      const { data, error } = await admin.from("comprobantes_electronicos")
        .update({ request_fiscal: payload, request_fiscal_at: new Date().toISOString() }).eq("id", c.id).eq("lock_token", c.lock_token).select("id");
      if (error || !data?.length) throw new Error("No se pudo guardar la solicitud fiscal");
    },
    log: (entry) => writeLog(admin, entry),
    async finish(c, patch) {
      const { data, error } = await admin.from("comprobantes_electronicos").update(patch).eq("id", c.id).eq("lock_token", c.lock_token).select("id");
      if (error || !data?.length) throw new Error("No se pudo actualizar el estado del comprobante");
    },
    send: (payload) => gtiCargarDocumento(denoFetch, creds, payload),
    now: () => new Date().toISOString(),
  };
}

export const TIPO_DOC_GTI: Record<string, number> = { FE: 1, NC: 3, TE: 4 };
export const SIMPLE_STATE: Record<string, string> = {
  PENDING: "EN_PROCESO", PROCESSING: "EN_PROCESO", ISSUED: "ENVIADO", ACCEPTED: "ENVIADO", UNKNOWN: "EN_REVISION", ERROR: "CON_ERROR", REJECTED: "CON_ERROR",
};
