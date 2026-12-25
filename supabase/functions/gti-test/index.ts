// Admin-only guided integration test. "preflight" never writes or contacts GTI.
// "send" needs the typed confirmation, a complete preflight, and sends one isolated document (no sale, no stock).
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { authenticate, gtiGate, json, makeEmitDeps, type Caller } from "../_shared/gti/server.ts";
import { runEmission } from "../_shared/gti/emit-core.ts";
import { evaluatePreflight, type PreflightInput } from "../_shared/gti/preflight.ts";

export const CONFIRM_PHRASE = "ENVIAR";
const Selection = {
  doc_type: z.enum(["TE", "FE"]).default("TE"),
  cash_register_id: z.string().uuid().nullable().optional(),
  items: z.array(z.object({ product_id: z.string().uuid(), quantity: z.number().positive().max(999) })).max(20).default([]),
  receptor: z.object({ tipo_ident: z.union([z.literal(1), z.literal(2)]), identificacion: z.string().regex(/^\d{9,10}$/), nombre: z.string().trim().min(1).max(100) }).nullable().optional(),
};
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preflight"), ...Selection }),
  z.object({ action: z.literal("send"), request_id: z.string().uuid(), confirm: z.literal(CONFIRM_PHRASE), ...Selection }),
  z.object({ action: z.literal("resume"), comprobante_id: z.string().uuid(), confirm: z.literal(CONFIRM_PHRASE) }),
]);
type Sel = { doc_type: "TE" | "FE"; cash_register_id?: string | null; items: { product_id: string; quantity: number }[]; receptor?: { tipo_ident: 1 | 2; identificacion: string; nombre: string } | null };

async function gather(caller: Caller, sel: Sel) {
  const db = caller.admin;
  const [em, regs, prods, open, issued] = await Promise.all([
    db.from("emisor_config").select("cedula_tipo, cedula_numero, razon_social, correo_electronico, ambiente, gti_num_cuenta, gti_usuario").limit(1).maybeSingle(),
    db.from("cash_registers").select("id, name, active, gti_terminal, supermarket_id, supermarkets(name, active, gti_sucursal, codigo_actividad)").order("name").limit(200),
    db.from("products").select("id, code, name, price, tax_rate, cabys_code, tax_code, tax_rate_code, gti_unit_code, is_service, fiscal_confirmed_at, active, is_test").eq("active", true).order("name").order("id").limit(1000),
    db.from("comprobantes_electronicos").select("id, numero_factura_interno, status").eq("is_integration_test", true).in("status", ["PENDING", "PROCESSING", "UNKNOWN"]).limit(1).maybeSingle(),
    db.from("comprobantes_electronicos").select("gti_num_cuenta").in("status", ["ISSUED", "ACCEPTED", "REJECTED"]).order("created_at", { ascending: false }).limit(1000),
  ]);
  if (em.error || regs.error || prods.error || open.error || issued.error) throw new Error("read failed");
  const active = (regs.data ?? []).filter((r) => r.active);
  const reg = sel.cash_register_id ? (regs.data ?? []).find((r) => r.id === sel.cash_register_id) ?? null : active.length === 1 ? active[0] : null;
  const sup = reg ? (Array.isArray(reg.supermarkets) ? reg.supermarkets[0] : reg.supermarkets) as { name: string; active: boolean; gti_sucursal: number | null; codigo_actividad: string | null } | null : null;
  const all = prods.data ?? [];
  const ready = (p: (typeof all)[number]) => !!p.fiscal_confirmed_at && !!p.cabys_code && p.tax_code != null && p.tax_rate_code != null && p.gti_unit_code != null && !p.is_service;
  const input: PreflightInput = {
    secretPresent: !!Deno.env.get("GTI_SANDBOX_CLAVE"),
    credentialProven: !!em.data?.gti_num_cuenta && (issued.data ?? []).some((c) => c.gti_num_cuenta === em.data!.gti_num_cuenta),
    emisor: em.data ?? null,
    supermarket: sup,
    register: reg ? { name: reg.name, active: reg.active, gti_terminal: reg.gti_terminal } : null,
    activeRegisters: active.length,
    docType: sel.doc_type,
    receptor: sel.receptor ? { tipoIdent: sel.receptor.tipo_ident, identificacion: sel.receptor.identificacion, nombre: sel.receptor.nombre } : null,
    products: sel.items.map((it) => {
      const p = all.find((x) => x.id === it.product_id);
      return p
        ? { code: p.code, name: p.name, quantity: it.quantity, price: String(p.price), taxRate: String(p.tax_rate), cabys: p.cabys_code, taxCode: p.tax_code, taxRateCode: p.tax_rate_code, unitCode: p.gti_unit_code, isService: p.is_service, confirmed: !!p.fiscal_confirmed_at, active: true }
        : { code: "?", name: "Producto no disponible", quantity: it.quantity, price: "0", taxRate: "0", cabys: null, taxCode: null, taxRateCode: null, unitCode: null, isService: false, confirmed: false, active: false };
    }),
    catalog: { total: all.filter((p) => !p.is_test).length, unclassified: all.filter((p) => !p.is_test && !ready(p)).map((p) => ({ code: p.code, name: p.name })) },
    openTest: open.data ? { numero: open.data.numero_factura_interno, status: open.data.status } : null,
  };
  return {
    input, registerId: reg?.id ?? null, openTestId: open.data?.id ?? null,
    registers: (regs.data ?? []).map((r) => ({ id: r.id, name: r.name, active: r.active })),
    products: all.map((p) => ({ id: p.id, code: p.code, name: p.name, price: p.price, tax_rate: p.tax_rate, ready: ready(p), is_test: p.is_test })),
  };
}

async function emit(caller: Caller, comprobanteId: string) {
  const { data: comp } = await caller.admin.from("comprobantes_electronicos").select("id, status, is_integration_test, gti_num_cuenta, consecutivo_gti, numero_factura_interno").eq("id", comprobanteId).maybeSingle();
  if (!comp || !comp.is_integration_test) return json({ error: "Prueba no encontrada" }, 404);
  if (comp.status !== "PENDING") return json({ ok: true, sent: false, comprobante_id: comp.id, numero: comp.numero_factura_interno, status: comp.status, consecutivo: comp.consecutivo_gti, reason: "La prueba ya fue procesada; no se envió de nuevo" });
  const gate = await gtiGate(caller.admin, comp.gti_num_cuenta, { integrationTest: true });
  if (gate instanceof Response) return gate;
  const result = await runEmission(makeEmitDeps(caller.admin, gate.creds), comp.id, caller.userId);
  const it = result.interpretation;
  // The full (redacted) GTI response is already stored on the document and in its history; this is only the summary shown on screen.
  return json({ ok: true, sent: result.sent, comprobante_id: comp.id, numero: comp.numero_factura_interno, status: result.status, consecutivo: it?.consecutivo ?? null,
    clave: it?.claveNumerica ?? null, gti: it ? { estado: it.estado, codigo: it.codigo, detalle: it.detalle, error: it.error, num_carga: it.numCarga } : null, saved: result.sent, reason: result.reason });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    if (!caller.isAdmin) return json({ error: "Solo el administrador puede usar la prueba de GTI" }, 403);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Solicitud inválida o sin la confirmación escrita", fields: parsed.error.flatten().fieldErrors }, 400);
    const body = parsed.data;

    if (body.action === "resume") return await emit(caller, body.comprobante_id);

    const g = await gather(caller, body as Sel);
    const pre = evaluatePreflight(g.input);
    if (body.action === "preflight") {
      return json({ ...pre, registers: g.registers, products: g.products, register_id: g.registerId, open_test_id: g.openTestId, unclassified: g.input.catalog.unclassified });
    }
    if (!pre.ready) return json({ ok: false, error: "La verificación previa no está completa; no se envió nada", checks: pre.checks });
    const { data: created, error } = await caller.admin.rpc("gti_test_create", {
      p_request_id: body.request_id, p_actor: caller.userId, p_cash_register_id: g.registerId, p_document_type: body.doc_type,
      p_items: body.items, p_receptor: body.receptor ?? null,
    });
    if (error || !created) return json({ ok: false, error: error?.code === "P0001" ? error.message : "No se pudo crear la prueba; no se envió nada" });
    return await emit(caller, (created as { comprobante_id: string }).comprobante_id);
  } catch (_e) {
    console.error("gti-test failed");
    return json({ error: "No se pudo completar la operación" }, 500);
  }
});
