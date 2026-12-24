import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { authenticate, gtiGate, json, makeEmitDeps, SIMPLE_STATE } from "../_shared/gti/server.ts";
import { runEmission } from "../_shared/gti/emit-core.ts";

const Body = z.object({ comprobante_id: z.string().uuid() });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    if (!caller.isAdmin && !caller.roles.includes("cashier")) return json({ error: "No autorizado" }, 403);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Solicitud inválida", fields: parsed.error.flatten().fieldErrors }, 400);

    const { data: comp } = await caller.admin.from("comprobantes_electronicos")
      .select("id, status, cashier_id, gti_num_cuenta, consecutivo_gti").eq("id", parsed.data.comprobante_id).maybeSingle();
    // Same answer for "not found" and "not yours": no information about other registers leaks.
    if (!comp || (!caller.isAdmin && comp.cashier_id !== caller.userId)) return json({ error: "Comprobante no encontrado" }, 404);
    if (comp.status !== "PENDING") {
      return json({ state: SIMPLE_STATE[comp.status], status: caller.isAdmin ? comp.status : undefined, consecutivo: comp.consecutivo_gti, sent: false });
    }
    const gate = await gtiGate(caller.admin, comp.gti_num_cuenta);
    if (gate instanceof Response) return gate;

    const result = await runEmission(makeEmitDeps(caller.admin, gate.creds), comp.id, caller.userId);
    if (!result.claimed) return json({ state: "EN_PROCESO", sent: false });
    return json({
      state: SIMPLE_STATE[result.status ?? "PENDING"], sent: result.sent,
      consecutivo: result.interpretation?.consecutivo ?? null,
      ...(caller.isAdmin ? { status: result.status, reason: result.reason } : {}),
    });
  } catch (_e) {
    console.error("gti-emit failed");
    return json({ error: "No se pudo completar la operación" }, 500);
  }
});
