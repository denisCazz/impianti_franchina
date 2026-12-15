import fs from "fs";
import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken, SESSION_COOKIE } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { inlineKind, mimeFor, resolveStored } from "@/lib/files";
import { getFromR2, r2KeyFromPercorso } from "@/lib/r2";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }
  await ensureReady();
  const { id } = await context.params;
  const found = await query<{ percorso: string; nome: string }>(
    `SELECT percorso, nome FROM documenti WHERE id = $1`,
    [Number(id)]
  );
  const doc = found.rows[0];
  if (!doc) return NextResponse.json({ error: "File non trovato" }, { status: 404 });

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
