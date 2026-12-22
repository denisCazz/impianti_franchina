import crypto from "crypto";
import { NextResponse } from "next/server";
import { adminOnly, currentUser } from "@/lib/auth";
import { emailAdmin } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

// A pass for the assistant service, valid a few minutes: the chat asks for another one when it expires.
export async function GET() {
  const denied = await adminOnly();
  if (denied) return denied;
  const secret = process.env.ASSISTENTE_TOKEN;
  if (!secret) return NextResponse.json({ error: "Assistente non configurato" }, { status: 503 });
  const user = await currentUser();
  // Only the main admin also works on the other apps.
  const utente = `impianti:${user!.id}${user!.email === emailAdmin() ? ":principale" : ""}`;
  const payload = Buffer.from(JSON.stringify({ utente, exp: Date.now() + 10 * 60_000 })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(`assistente:${payload}`).digest("base64url");
  return NextResponse.json({ token: `${payload}.${sig}` }, { headers: { "Cache-Control": "no-store" } });
}
