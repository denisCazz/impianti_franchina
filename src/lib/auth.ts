import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { cache } from "react";
import { emailAdmin, ensureReady } from "./bootstrap";
import { segretoCodice } from "./codice";
import { query } from "./db";
import { vedeAzienda, vedeModulo, type Modulo, type Utente } from "./ruoli";

export const SESSION_COOKIE = "impianti_session";
const SESSION_DAYS = 30;
// The main admin signs in with the phone code (lib/codice.ts) and again every week.
const ADMIN_DAYS = 7;

type Chiavi = { email: string; password_hash: string; sessioni: number };
type UserRow = Utente & Chiavi;

function secret() {
  const value = process.env.AUTH_SECRET;
  if (value) return value;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET mancante");
  return "impianti-franchina-session";
}

function sign(payload: string) {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

// Changes with the password, so a reset closes the sessions already open. So does raising "sessioni"
// and, for the main admin, changing ADMIN_TOTP.
function versione({ email, password_hash, sessioni }: Chiavi) {
  const codice = email === emailAdmin() ? segretoCodice() : "";
  return crypto.createHash("sha256").update((sessioni ? `${password_hash}:${sessioni}` : password_hash) + codice).digest("base64url").slice(0, 12);
}

export async function apriSessione(user: { id: number }) {
  const found = await query<Chiavi>(`SELECT email, password_hash, sessioni FROM users WHERE id = $1`, [user.id]);
  const durata = 60 * 60 * 24 * (found.rows[0].email === emailAdmin() ? ADMIN_DAYS : SESSION_DAYS);
  const payload = Buffer.from(
    JSON.stringify({ id: user.id, v: versione(found.rows[0]), exp: Date.now() + durata * 1000 }),
    "utf8"
  ).toString("base64url");
  const jar = await cookies();
  jar.set(SESSION_COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: durata,
  });
}

function leggiToken(token?: string | null) {
  const [payload, sig] = (token || "").split(".");
  if (!payload || !sig) return null;
  const left = Buffer.from(sig);
  const right = Buffer.from(sign(payload));
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { id?: number; v?: string; exp?: number };
    if (!parsed.id || !parsed.v || !parsed.exp || Date.now() > parsed.exp) return null;
    return { id: parsed.id, v: parsed.v };
  } catch {
    return null;
  }
}

// Role, companies and status are read from the database at every request:
// a change made by the admin applies at once, without waiting for a new login.
export const currentUser = cache(async (): Promise<Utente | null> => {
  const jar = await cookies();
  const session = leggiToken(jar.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  await ensureReady();
  const found = await query<UserRow>(
    `SELECT id, email, nome, ruolo, aziende, moduli, password_hash, sessioni FROM users WHERE id = $1 AND attivo`,
    [session.id]
  );
  const row = found.rows[0];
  if (!row || versione(row) !== session.v) return null;
  return { id: row.id, email: row.email, nome: row.nome, ruolo: row.ruolo, aziende: row.aziende, moduli: row.moduli };
});

export async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error("Non autorizzato");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.ruolo !== "admin") throw new Error("Operazione riservata all'amministratore");
  return user;
}

// For the few things an operator may write: the plant must belong to one of their companies.
export async function requireImpianto(impiantoId: number, modulo: Modulo) {
  const user = await requireUser();
  const found = await query<{ azienda: string | null }>(`SELECT azienda FROM impianti WHERE id = $1`, [impiantoId]);
  if (!found.rows[0] || !vedeAzienda(user, found.rows[0].azienda)) throw new Error("Impianto non trovato");
  if (!vedeModulo(user, modulo)) throw new Error("Non autorizzato");
  return user;
}

// For API routes: the error response to return, or null when the user is an admin.
export async function adminOnly() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  if (user.ruolo !== "admin") return NextResponse.json({ error: "Operazione riservata all'amministratore" }, { status: 403 });
  return null;
}
