import crypto from "crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { Avviso, conferma, descrivi, esegui } from "@/lib/assistente";
import { autore } from "@/lib/assistente-accessi";
import { backupDatabaseToR2 } from "@/lib/backup";
import { ensureReady } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

function autorizzato(request: NextRequest) {
  const secret = process.env.ASSISTENTE_TOKEN;
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  const given = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
  return Boolean(secret) && crypto.timingSafeEqual(digest(given), digest(secret!));
}

// Called only by the assistant service, never by the browser.
export async function POST(request: NextRequest) {
  if (!autorizzato(request)) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  try {
    await ensureReady();
    const form = await request.formData();
    const d = JSON.parse(String(form.get("richiesta"))) as Record<string, unknown>;
    const nome = await autore(d.utente);
    if (!nome) return NextResponse.json({ error: "Operazione riservata all'amministratore" }, { status: 403 });
    if (d.azione === "descrivi") return NextResponse.json(await descrivi(d.pagina));
    if (d.azione === "conferma") return NextResponse.json(await conferma(d.strumento, d.dati));
    if (d.azione !== "esegui") return NextResponse.json({ error: "Azione sconosciuta" }, { status: 400 });
    const file = new Map<string, { nome: string; bytes: Buffer }>();
    for (const [id, value] of form) if (value instanceof File) file.set(id, { nome: value.name, bytes: Buffer.from(await value.arrayBuffer()) });
    const esito = await esegui(d.strumento, d.dati, file, nome);
    if (esito.modificati.length) after(() => backupDatabaseToR2(false).catch(() => {}));
    return NextResponse.json(esito);
  } catch (error) {
    if (error instanceof Avviso) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("Assistente", error);
    return NextResponse.json({ error: "Errore interno, operazione non riuscita" }, { status: 500 });
  }
}
