import fs from "fs";
import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { inlineKind, mimeFor, resolveStored } from "@/lib/files";
import { vedeAzienda } from "@/lib/ruoli";
import { getFromR2, r2KeyFromPercorso } from "@/lib/r2";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  await ensureReady();
  const { id } = await context.params;
  const found = await query<{ percorso: string; nome: string; azienda: string | null }>(
    `SELECT d.percorso, d.nome, v.azienda
     FROM documenti d LEFT JOIN impianti v ON v.id = d.impianto_id
     WHERE d.id = $1`,
    [Number(id)]
  );
  const doc = found.rows[0];
  // Files of other companies, or not linked to anything, do not exist for an operator.
  if (!doc || !vedeAzienda(user, doc.azienda)) return NextResponse.json({ error: "File non trovato" }, { status: 404 });

  const inline = inlineKind(doc.nome);
  const encoded = encodeURIComponent(doc.nome);
  const headers: Record<string, string> = {
    "Content-Type": mimeFor(doc.nome),
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`,
    "Cache-Control": "private, max-age=3600",
  };

  if (doc.percorso.startsWith("r2/")) {
    try {
      const obj = await getFromR2(r2KeyFromPercorso(doc.percorso));
      if (!obj.Body) return NextResponse.json({ error: "File mancante su R2" }, { status: 404 });
      if (obj.ContentLength) headers["Content-Length"] = String(obj.ContentLength);
      const stream = obj.Body.transformToWebStream();
      return new NextResponse(stream, { headers });
    } catch {
      return NextResponse.json({ error: "File non trovato su R2" }, { status: 404 });
    }
  }

  let absolute: string;
  try {
    absolute = resolveStored(doc.percorso);
  } catch {
    return NextResponse.json({ error: "Percorso non valido" }, { status: 400 });
  }
  if (!fs.existsSync(absolute)) return NextResponse.json({ error: "File mancante" }, { status: 404 });

  const stream = fs.createReadStream(absolute);
  return new NextResponse(stream as unknown as ReadableStream, { headers });
}
