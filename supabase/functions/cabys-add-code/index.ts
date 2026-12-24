import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { authenticate, json } from "../_shared/gti/server.ts";

// Adds one CABYS code to the store catalogue after verifying it against the official Hacienda service.
const Body = z.object({ code: z.string().regex(/^\d{13}$/) });
const SOURCE = "https://api.hacienda.go.cr/fe/cabys";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    if (!caller.isAdmin) return json({ error: "Solo el administrador puede agregar códigos" }, 403);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "El código CABYS debe tener 13 dígitos" }, 400);
    const code = parsed.data.code;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    let rows: unknown;
    try {
      const res = await fetch(`${SOURCE}?codigo=${code}`, { signal: ctrl.signal });
      if (!res.ok) return json({ error: "El servicio oficial de Hacienda no respondió. Intente más tarde." }, 502);
      rows = await res.json();
    } catch {
      return json({ error: "No se pudo consultar el servicio oficial de Hacienda" }, 502);
    } finally { clearTimeout(timer); }

    const hit = Array.isArray(rows) ? rows.find((r) => r && String(r.codigo) === code) : null;
    if (!hit || typeof hit.descripcion !== "string") return json({ error: "Hacienda no reconoce ese código CABYS" }, 404);
    const rate = typeof hit.impuesto === "number" && hit.impuesto >= 0 && hit.impuesto <= 100 ? hit.impuesto : null;
    const cats = Array.isArray(hit.categorias) ? hit.categorias.filter((c: unknown) => typeof c === "string") : [];

    const { data: existing } = await caller.admin.from("cabys_codes").select("code, source").eq("code", code).maybeSingle();
    const row = {
      code, description: hit.descripcion.trim(), description_search: "", tax_rate: rate, categories: cats,
      category_1: cats[0] ?? null, category_2: cats[1] ?? null, active: true,
      ...(existing ? {} : { source: "hacienda_api", added_manually: true, filter_rule: "manual" }),
    };
    const { error } = await caller.admin.from("cabys_codes").upsert(row, { onConflict: "code" });
    if (error) return json({ error: "No se pudo guardar el código" }, 500);
    return json({ code, description: row.description, tax_rate: rate, category_1: row.category_1, already_existed: !!existing });
  } catch (_e) {
    console.error("cabys-add-code failed");
    return json({ error: "No se pudo completar la operación" }, 500);
  }
});
