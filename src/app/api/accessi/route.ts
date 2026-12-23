import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { Rifiuto, elenco, salva } from "@/lib/accessi";
import { apriSessione } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { verificaAccessi } from "@/lib/sso";

export const dynamic = "force-dynamic";

// Relative redirects: behind the proxy the app does not know its public address.
const vai = (path: string) =>
  new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

// A person arriving from Accessi, with a one-time token.
export async function GET(request: NextRequest) {
  const persona = verificaAccessi(request.nextUrl.searchParams.get("token"), "impianti");
  if (!persona) return vai("/login");
  await ensureReady();
  const found = await query<{ id: number }>(`SELECT id FROM users WHERE accessi_id = $1 AND attivo`, [persona]);
  if (!found.rows[0]) return vai("/login");
  await apriSessione(found.rows[0]);
  return vai("/");
}

function autorizzato(request: NextRequest) {
  const secret = process.env.ACCESSI_TOKEN;
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  const given = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
  return Boolean(secret) && crypto.timingSafeEqual(digest(given), digest(secret!));
}

// Called only by the Accessi server, never by the browser.
export async function POST(request: NextRequest) {
  if (!autorizzato(request)) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const d = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    await ensureReady();
    if (d?.azione === "elenco") return NextResponse.json(await elenco());
    if (d?.azione === "salva") return NextResponse.json(await salva(d));
    return NextResponse.json({ error: "Azione sconosciuta" }, { status: 400 });
  } catch (error) {
    if (error instanceof Rifiuto) return NextResponse.json({ error: error.message, scollegata: error.scollegata }, { status: 422 });
    console.error("Accessi", error);
    return NextResponse.json({ error: "Errore interno, operazione non riuscita" }, { status: 500 });
  }
}
