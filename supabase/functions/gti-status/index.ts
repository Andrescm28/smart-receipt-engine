import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { decodeBase64, encodeBase64 } from "jsr:@std/encoding@1/base64";
import { z } from "npm:zod@3";
import { authenticate, denoFetch, gtiGate, json, TIPO_DOC_GTI, writeLog } from "../_shared/gti/server.ts";
import { gtiConsultaDocumento, gtiConsultaXmlEnviado, gtiEstadoHacienda, gtiPdfEmision } from "../_shared/gti/client.ts";
import { extractXml, extractFiscalEmissionDate, interpretConsultaDocumento, interpretEstadoHacienda, parseJsonPreservingDigits } from "../_shared/gti/response.ts";
import { redactDeep } from "../_shared/gti/sanitize.ts";

const Body = z.object({ comprobante_id: z.string().uuid(), action: z.enum(["documento", "hacienda", "xml", "pdf"]) });
const STALE_MS = 2 * 60 * 1000;
const safeJson = (t: string | null) => { try { return t ? redactDeep(parseJsonPreservingDigits(t)) : null; } catch { return t ? { raw: t.slice(0, 20000) } : null; } };
const b64 = (s: string) => { try { return new TextDecoder().decode(decodeBase64(s.replace(/\s+/g, ""))); } catch { return null; } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    if (!caller.isAdmin) return json({ error: "Solo el administrador puede consultar a GTI" }, 403);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Solicitud inválida", fields: parsed.error.flatten().fieldErrors }, 400);
    const { comprobante_id: id, action } = parsed.data;
    const db = caller.admin;

    const { data: comp } = await db.from("comprobantes_electronicos")
      .select("id, status, doc_type, numero_factura_interno, consecutivo_gti, gti_num_cuenta, locked_at, is_integration_test").eq("id", id).maybeSingle();
    if (!comp) return json({ error: "Comprobante no encontrado" }, 404);
    // Follow-up queries on an admin-confirmed test document work with the emission switch off.
    const gate = await gtiGate(db, comp.gti_num_cuenta, { integrationTest: comp.is_integration_test === true });
    if (gate instanceof Response) return gate;
    const started = new Date().toISOString();

    // A send that never recorded its result is indeterminate, never "not sent".
    if (comp.status === "PROCESSING" && comp.locked_at && Date.now() - new Date(comp.locked_at).getTime() > STALE_MS) {
      const { data: moved } = await db.from("comprobantes_electronicos")
        .update({ status: "UNKNOWN", needs_admin_review: true, locked_at: null, lock_token: null }).eq("id", id).eq("status", "PROCESSING").select("id");
      if (moved?.length) {
        comp.status = "UNKNOWN";
        await writeLog(db, { comprobante_id: id, accion: "STALE_LOCK", estado_resultado: "UNKNOWN", mensaje: "Envío sin resultado registrado", actor_id: caller.userId, status_before: "PROCESSING", status_after: "UNKNOWN" });
      }
    }

    if (action === "documento") {
      const { error: queryError } = await db.rpc("fiscal_query_claim", { p_comprobante_id: id, p_actor: caller.userId });
      if (queryError) return json({ error: "Límite de GTI: 5 consultas por comprobante cada 10 minutos", code: "rate_limited" }, 429);
      const r = await gtiConsultaDocumento(denoFetch, gate.creds, TIPO_DOC_GTI[comp.doc_type], comp.numero_factura_interno);
      const it = r.httpStatus === 200 ? interpretConsultaDocumento(r.bodyText) : null;
      const outcome = r.timedOut || r.httpStatus === null ? "NO_RESPONSE" : it?.found ? "FOUND" : r.httpStatus === 200 ? "NOT_FOUND" : "HTTP_ERROR";
      let after = comp.status;
      if (outcome === "FOUND" && comp.status === "UNKNOWN") {
        const { data: upd } = await db.from("comprobantes_electronicos")
          .update({ status: "ISSUED", consecutivo_gti: it!.consecutivo, issued_at: new Date().toISOString(), needs_admin_review: true })
          .eq("id", id).eq("status", "UNKNOWN").select("id");
        if (upd?.length) after = "ISSUED";
      } else if (outcome === "NOT_FOUND" && comp.status === "UNKNOWN") {
        await db.from("comprobantes_electronicos").update({ needs_admin_review: true }).eq("id", id).eq("status", "UNKNOWN");
      }
      await writeLog(db, {
        comprobante_id: id, accion: "QUERY_DOC", estado_resultado: outcome, actor_id: caller.userId, http_status: r.httpStatus,
        response_payload: safeJson(r.bodyText), started_at: started, finished_at: new Date().toISOString(), status_before: comp.status, status_after: after,
        mensaje: outcome === "FOUND" ? `GTI reporta el consecutivo ${it!.consecutivo}. GTI solo devuelve el último documento con este número; revise posibles duplicados.`
          : outcome === "NOT_FOUND" ? "GTI no encontró el documento. Esto no garantiza que no se haya emitido." : "Consulta sin respuesta utilizable",
      });
      return json({ outcome, status: after, consecutivo: it?.consecutivo ?? null });
    }

    if (!comp.consecutivo_gti) return json({ error: "El comprobante aún no tiene consecutivo de GTI" }, 409);

    if (action === "hacienda") {
      const r = await gtiEstadoHacienda(denoFetch, gate.creds, comp.consecutivo_gti);
      const it = r.httpStatus === 200 ? interpretEstadoHacienda(r.bodyText) : { outcome: "UNRECOGNIZED" as const, label: null };
      const payload = safeJson(r.bodyText);
      let after = comp.status;
      const patch: Record<string, unknown> = { hacienda_respuesta: payload, hacienda_estado: it.label, hacienda_consultado_at: new Date().toISOString() };
      if (comp.status === "ISSUED" && (it.outcome === "ACCEPTED" || it.outcome === "REJECTED")) { patch.status = it.outcome; after = it.outcome; }
      if (r.httpStatus !== null) await db.from("comprobantes_electronicos").update(patch).eq("id", id);
      await writeLog(db, {
        comprobante_id: id, accion: "QUERY_HACIENDA", estado_resultado: r.httpStatus === null ? "NO_RESPONSE" : it.outcome, actor_id: caller.userId,
        http_status: r.httpStatus, response_payload: payload, started_at: started, finished_at: new Date().toISOString(), status_before: comp.status, status_after: after,
        mensaje: it.outcome === "PENDING" ? "Hacienda: pendiente por enviar (101)" : it.outcome === "UNRECOGNIZED" ? "Respuesta conservada sin interpretar" : `Hacienda: ${it.outcome}`,
      });
      return json({ outcome: it.outcome, status: after, label: it.label });
    }

    if (action === "xml") {
      const r = await gtiConsultaXmlEnviado(denoFetch, gate.creds, comp.consecutivo_gti);
      const xml = r.httpStatus === 200 ? extractXml(r.bodyText, b64) : null;
      if (xml) await db.from("comprobantes_electronicos").update({ xml_firmado: xml, original_emission_at: extractFiscalEmissionDate(xml) }).eq("id", id);
      await writeLog(db, {
        comprobante_id: id, accion: "QUERY_XML", estado_resultado: xml ? "FOUND" : r.httpStatus === null ? "NO_RESPONSE" : "NOT_AVAILABLE", actor_id: caller.userId,
        http_status: r.httpStatus, response_payload: xml ? { xml_bytes: xml.length } : safeJson(r.bodyText), started_at: started, finished_at: new Date().toISOString(),
        status_before: comp.status, status_after: comp.status, mensaje: xml ? "XML guardado" : "GTI no devolvió un XML reconocible",
      });
      return json({ available: !!xml });
    }

    const r = await gtiPdfEmision(denoFetch, gate.creds, comp.consecutivo_gti);
    await writeLog(db, {
      comprobante_id: id, accion: "QUERY_PDF", estado_resultado: r.bytes ? "FOUND" : r.httpStatus === null ? "NO_RESPONSE" : "NOT_AVAILABLE", actor_id: caller.userId,
      http_status: r.httpStatus, response_payload: r.bytes ? { pdf_bytes: r.bytes.length } : safeJson(r.bodyText), started_at: started, finished_at: new Date().toISOString(),
      status_before: comp.status, status_after: comp.status, mensaje: r.bytes ? "PDF obtenido" : "GTI no devolvió el PDF (opcional, no afecta la emisión)",
    });
    return json({ available: !!r.bytes, pdf_base64: r.bytes ? encodeBase64(r.bytes) : null });
  } catch (_e) {
    console.error("gti-status failed");
    return json({ error: "No se pudo completar la consulta" }, 500);
  }
});
