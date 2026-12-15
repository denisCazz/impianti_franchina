import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { backupDatabaseToR2 } from "@/lib/backup";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { saveStoredFile } from "@/lib/files";
import { extractInvoiceData } from "@/lib/invoice-extractor";
import { listFatture } from "@/lib/impianti";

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
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Seleziona un file fattura" }, { status: 400 });
  }
  if (file.size > 40 * 1024 * 1024) {
    return NextResponse.json({ error: "File troppo grande (max 40 MB)" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const saved = await saveStoredFile("fatture", codice, file.name, bytes);

  const docRes = await query<{ id: number }>(
    `INSERT INTO documenti (impianto_id, percorso, nome, cartella, bytes)
     VALUES ($1, $2, $3, 'Fatture', $4)
     ON CONFLICT (percorso) DO UPDATE SET bytes = EXCLUDED.bytes, nome = EXCLUDED.nome
     RETURNING id`,
    [impiantoId, saved.percorso, file.name, bytes.length]
  );
  const documentoId = docRes.rows[0].id;

  const extracted = await extractInvoiceData(file.name, bytes);
  const fatturaRes = await query<{ id: number }>(
    `INSERT INTO fatture (
       impianto_id, documento_id, fornitore, numero, data,
       imponibile, iva, totale, stato_estrazione, note, raw_json
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      impiantoId,
      documentoId,
      extracted.fornitore,
      extracted.numero,
      extracted.data,
      extracted.imponibile,
      extracted.iva,
      extracted.totale,
      extracted.stato,
      extracted.message || "",
      extracted.raw ? JSON.stringify(extracted.raw) : null,
    ]
  );
  const fatturaId = fatturaRes.rows[0].id;

  if (extracted.voci.length > 0) {
    const ordini = extracted.voci.map((_, i) => i);
    const attivita = extracted.voci.map((v) => v.attivita);
    const quantita = extracted.voci.map((v) => v.quantita);
    const prezzi = extracted.voci.map((v) => v.prezzo_unitario);
    const costi = extracted.voci.map((v) => v.costo);
    const ive = extracted.voci.map((v) => v.iva_percent);

    await query(
      `INSERT INTO fattura_voci (fattura_id, ordine, attivita, quantita, prezzo_unitario, costo, iva_percent)
       SELECT $1, u.ordine, u.attivita, u.quantita, u.prezzo_unitario, u.costo, u.iva_percent
       FROM unnest($2::int[], $3::text[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[])
         AS u(ordine, attivita, quantita, prezzo_unitario, costo, iva_percent)`,
      [fatturaId, ordini, attivita, quantita, prezzi, costi, ive]
    );
  }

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
