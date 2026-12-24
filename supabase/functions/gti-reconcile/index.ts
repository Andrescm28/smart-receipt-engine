import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { authenticate, json, writeLog } from "../_shared/gti/server.ts";

// Admin-only, audited decisions about documents that failed or whose result is indeterminate. Never contacts GTI.
const Body = z.object({
  comprobante_id: z.string().uuid(),
  decision: z.enum(["mark_not_issued", "requeue_same", "requeue_rebuild"]),
  reason: z.string().trim().min(10).max(500),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    if (!caller.isAdmin) return json({ error: "Solo el administrador puede conciliar comprobantes" }, 403);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Solicitud inválida", fields: parsed.error.flatten().fieldErrors }, 400);
    const { comprobante_id: id, decision, reason } = parsed.data;
    const db = caller.admin;

    const { data: comp } = await db.from("comprobantes_electronicos").select("id, status").eq("id", id).maybeSingle();
    if (!comp) return json({ error: "Comprobante no encontrado" }, 404);

    if (comp.status === "UNKNOWN") {
      // An indeterminate send may only be closed or resent after GTI was asked at least once and did not find it.
      const { count } = await db.from("comprobantes_logs").select("id", { count: "exact", head: true })
        .eq("comprobante_id", id).eq("accion", "QUERY_DOC").eq("estado_resultado", "NOT_FOUND");
      if (!count) return json({ error: "Primero consulte el documento en GTI. Solo con una consulta negativa registrada se puede decidir.", code: "query_required" }, 409);
      if (decision === "requeue_rebuild") return json({ error: "Un envío indeterminado solo puede reenviarse con la misma solicitud" }, 409);
    } else if (comp.status === "ERROR") {
      if (decision === "mark_not_issued") return json({ error: "El comprobante ya está en error" }, 409);
    } else {
      return json({ error: "Solo se concilian comprobantes en UNKNOWN o ERROR" }, 409);
    }

    if (decision === "mark_not_issued") {
      const { data: upd, error } = await db.from("comprobantes_electronicos")
        .update({ status: "ERROR", needs_admin_review: false, gti_error: "Marcado como no emitido por el administrador" }).eq("id", id).eq("status", "UNKNOWN").select("id");
      if (error || !upd?.length) return json({ error: "El comprobante cambió de estado; vuelva a cargarlo" }, 409);
      await writeLog(db, { comprobante_id: id, accion: "RECONCILE", estado_resultado: "ERROR", mensaje: reason, actor_id: caller.userId, status_before: "UNKNOWN", status_after: "ERROR" });
      return json({ status: "ERROR" });
    }

    const { error } = await db.rpc("fiscal_requeue", { p_comprobante_id: id, p_actor: caller.userId, p_reason: reason, p_rebuild: decision === "requeue_rebuild" });
    if (error) return json({ error: "No se pudo reencolar el comprobante" }, 409);
    return json({ status: "PENDING" });
  } catch (_e) {
    console.error("gti-reconcile failed");
    return json({ error: "No se pudo completar la operación" }, 500);
  }
});
