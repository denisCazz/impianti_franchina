import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { saveStoredFile } from "@/lib/files";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }
  await ensureReady();

  const { id } = await context.params;
  const impiantoId = Number(id);
  if (!impiantoId) return NextResponse.json({ error: "Impianto non valido" }, { status: 400 });

  const found = await query<{ codice: string }>(`SELECT codice FROM impianti WHERE id = $1`, [impiantoId]);
  const codice = found.rows[0]?.codice;
  if (!codice) return NextResponse.json({ error: "Impianto non trovato" }, { status: 404 });

  const formData = await request.formData();
  const files = formData.getAll("file").filter((item): item is File => item instanceof File && item.size > 0);
  if (files.length === 0) {
    return NextResponse.json({ error: "Nessun file selezionato" }, { status: 400 });
  }

  const uploaded = [];
  for (const file of files) {
    if (file.size > 40 * 1024 * 1024) {
      return NextResponse.json({ error: `File troppo grande (max 40 MB): ${file.name}` }, { status: 400 });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const saved = await saveStoredFile("uploads", codice, file.name, bytes);
    const inserted = await query<{
      id: number;
      impianto_id: number;
      percorso: string;
      nome: string;
      cartella: string | null;
      bytes: number;
    }>(
      `INSERT INTO documenti (impianto_id, percorso, nome, cartella, bytes)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (percorso) DO UPDATE SET bytes = EXCLUDED.bytes, nome = EXCLUDED.nome
       RETURNING id, impianto_id, percorso, nome, cartella, bytes`,
      [impiantoId, saved.percorso, file.name, "Caricati dall'app", bytes.length]
    );
    uploaded.push(inserted.rows[0]);
  }

  revalidatePath("/");
  revalidatePath(`/impianti/${impiantoId}`);
  return NextResponse.json({ ok: true, documenti: uploaded });
}
