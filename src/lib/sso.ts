import crypto from "crypto";

// One-time tokens: signed with a shared secret, addressed to one app, valid for about a minute.
const MAX_MS = 90_000;
const globalForSso = globalThis as unknown as { ssoUsati?: Map<string, number> };
const usati = (globalForSso.ssoUsati ??= new Map());

type Gettone = { app?: string; exp?: number; id?: string; persona?: number; vai?: string };

function usa(uso: string, key: string | undefined, token: string | null, app: string): Gettone | null {
  const [payload, sig] = (token || "").split(".");
  if (!key || !payload || !sig) return null;
  const left = Buffer.from(sig);
  const right = Buffer.from(crypto.createHmac("sha256", key).update(`${uso}:${payload}`).digest("base64url"));
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Gettone;
    const now = Date.now();
    if (data.app !== app || !data.id || !data.exp || data.exp < now || data.exp > now + MAX_MS) return null;
    for (const [id, exp] of usati) if (exp < now) usati.delete(id);
    if (usati.has(data.id)) return null;
    usati.set(data.id, data.exp);
    return data;
  } catch {
    return null;
  }
}

// Where to land after signing in: a path of this app and nothing else.
const percorso = (vai: unknown) => (typeof vai === "string" && /^\/(?!\/)[\w\-./?=&#%]{0,300}$/.test(vai) ? vai : "/");

// The admin coming from the site (sito-franchina): the page they asked for, or null if the token is not valid.
export function verificaSso(token: string | null, app: string) {
  const gettone = usa("sso", process.env.INTEGRAZIONE_TOKEN, token, app);
  return gettone && percorso(gettone.vai);
}

// A person coming from the shared sign-in (accessi-franchina): their id there.
export function verificaAccessi(token: string | null, app: string) {
  const persona = usa("accessi", process.env.ACCESSI_TOKEN, token, app)?.persona;
  return Number.isInteger(persona) ? persona! : null;
}
