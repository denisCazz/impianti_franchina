import crypto from "crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "impianti_session";

function secret() {
  return process.env.AUTH_SECRET || "impianti-franchina-session";
}

export function hashPassword(password: string) {
  return crypto.createHash("sha256").update(`franchina:${password}`).digest("hex");
}

export function checkPassword(password: string, stored: string) {
  const hashed = hashPassword(password);
  const left = Buffer.from(hashed);
  const right = Buffer.from(stored);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function createSessionToken(email: string) {
  const payload = Buffer.from(
    JSON.stringify({ email, exp: Date.now() + 1000 * 60 * 60 * 24 * 30 }),
    "utf8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token?: string | null) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: string;
      exp?: number;
    };
    if (!parsed.email || (parsed.exp && Date.now() > parsed.exp)) return null;
    return { email: parsed.email };
  } catch {
    return null;
  }
}

export async function currentUser() {
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value);
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error("Non autorizzato");
  return user;
}
