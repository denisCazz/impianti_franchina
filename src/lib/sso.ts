import crypto from "crypto";

// One-time sign-in from the admin site (sito-franchina): a token signed with
// INTEGRAZIONE_TOKEN, addressed to one app, valid for about a minute.
const MAX_MS = 90_000;
const globalForSso = globalThis as unknown as { ssoUsati?: Map<string, number> };
const usati = (globalForSso.ssoUsati ??= new Map());

export function verificaSso(token: string | null, app: string) {
  const key = process.env.INTEGRAZIONE_TOKEN;
  const [payload, sig] = (token || "").split(".");
  if (!key || !payload || !sig) return false;
  const left = Buffer.from(sig);
  const right = Buffer.from(crypto.createHmac("sha256", key).update(`sso:${payload}`).digest("base64url"));
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { app?: string; exp?: number; id?: string };
    const now = Date.now();
    if (data.app !== app || !data.id || !data.exp || data.exp < now || data.exp > now + MAX_MS) return false;
    for (const [id, exp] of usati) if (exp < now) usati.delete(id);
    if (usati.has(data.id)) return false;
    usati.set(data.id, data.exp);
    return true;
  } catch {
    return false;
  }
}
