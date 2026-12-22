import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { adminOnly } from "@/lib/auth";
import { backupDatabaseToR2 } from "@/lib/backup";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { salvaFattura } from "@/lib/fatture";
import { extractInvoiceData } from "@/lib/invoice-extractor";
import { listFatture } from "@/lib/impianti";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const denied = await adminOnly();
  if (denied) return denied;
  await ensureReady();

  const { id } = await context.params;
  const impiantoId = Number(id);
  if (!impiantoId) return NextResponse.json({ error: "Impianto non valido" }, { status: 400 });

  const found = await query<{ codice: string }>(`SELECT codice FROM impianti WHERE id = $1`, [impiantoId]);
  const codice = found.rows[0]?.codice;
  if (!codice) return NextResponse.json({ error: "Impianto non trovato" }, { status: 404 });

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Seleziona un file fattura" }, { status: 400 });
  }
  if (file.size > 40 * 1024 * 1024) {
    return NextResponse.json({ error: "File troppo grande (max 40 MB)" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const extracted = await extractInvoiceData(file.name, bytes);
  const fatturaId = await salvaFattura({ id: impiantoId, codice }, extracted, { nome: file.name, bytes });

  backupDatabaseToR2(false).catch(() => {});
  revalidatePath("/");
  revalidatePath(`/impianti/${impiantoId}`);

  const all = await listFatture(impiantoId);
  const fattura = all.find((f) => f.id === fatturaId) || null;
  return NextResponse.json({
    ok: true,
    fattura,
    extractionMessage: extracted.message || null,
  });
}
