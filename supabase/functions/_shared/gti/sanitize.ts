// Redaction helpers: nothing that reaches logs or the database may contain the GTI password.
const SECRET_KEYS = new Set(["pclave", "clave", "password", "pwd", "pass", "token", "authorization", "apikey", "secret"]);
const SECRET_PARAMS = new Set(["pclave", "clave", "password", "token"]);
export const REDACTED = "***";

export function redactDeep<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => redactDeep(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEYS.has(k.toLowerCase()) ? REDACTED : redactDeep(v);
    }
    return out as T;
  }
  return value;
}

export function redactUrl(url: string): string {
  const u = new URL(url);
  for (const key of [...u.searchParams.keys()]) {
    if (SECRET_PARAMS.has(key.toLowerCase())) u.searchParams.set(key, REDACTED);
  }
  return u.toString();
}

/** Removes every literal or URL-encoded occurrence of the secret from free text (errors, raw bodies). */
export function redactText(text: string, secret: string | null | undefined): string {
  if (!text || !secret) return text;
  let out = text.split(secret).join(REDACTED);
  const enc = encodeURIComponent(secret);
  if (enc !== secret) out = out.split(enc).join(REDACTED);
  return out;
}
