import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { deleteStoredFile } from "@/lib/files";

export const dynamic = "force-dynamic";

function extensionOf(name: string) {
  const match = /\.[a-z0-9]{1,5}$/i.exec(name);
  return match ? match[0] : "";
}

// Renames only the name shown in the app: the stored file and its path stay the same.
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; docId: string }> }
) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }
  await ensureReady();

  const { id, docId } = await context.params;
  const impiantoId = Number(id);
  const documentId = Number(docId);
  if (!impiantoId || !documentId) {
    return NextResponse.json({ error: "Parametri non validi" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as { nome?: unknown } | null;
  let nome = String(body?.nome ?? "").replace(/[\\/\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (!nome) return NextResponse.json({ error: "Il nome non può essere vuoto" }, { status: 400 });
  if (nome.length > 200) return NextResponse.json({ error: "Nome troppo lungo" }, { status: 400 });

  const found = await query<{ nome: string }>(
    `SELECT nome FROM documenti WHERE id = $1 AND impianto_id = $2`,
    [documentId, impiantoId]
  );
  const doc = found.rows[0];
  if (!doc) return NextResponse.json({ error: "Documento non trovato" }, { status: 404 });

  // Keep the original extension: it decides how the file is shown and downloaded.
  const ext = extensionOf(doc.nome);
  if (ext && extensionOf(nome).toLowerCase() !== ext.toLowerCase()) nome = `${nome}${ext}`;

  await query(`UPDATE documenti SET nome = $2 WHERE id = $1`, [documentId, nome]);

  revalidatePath(`/impianti/${impiantoId}`);
  return NextResponse.json({ ok: true, nome });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; docId: string }> }
) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }
  await ensureReady();

  const { id, docId } = await context.params;
  const impiantoId = Number(id);
  const documentId = Number(docId);
  if (!impiantoId || !documentId) {
    return NextResponse.json({ error: "Parametri non validi" }, { status: 400 });
  }

  const found = await query<{ percorso: string }>(
    `SELECT percorso FROM documenti WHERE id = $1 AND impianto_id = $2`,
    [documentId, impiantoId]
  );
  const doc = found.rows[0];
  if (!doc) return NextResponse.json({ error: "Documento non trovato" }, { status: 404 });
  if (doc.percorso.startsWith("archivio/")) {
    return NextResponse.json({ error: "I file dell'archivio storico non sono eliminabili" }, { status: 403 });
  }

  await deleteStoredFile(doc.percorso);
  await query(`DELETE FROM documenti WHERE id = $1`, [documentId]);

  revalidatePath("/");
  revalidatePath(`/impianti/${impiantoId}`);
  return NextResponse.json({ ok: true });
}
