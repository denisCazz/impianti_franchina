import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { readStoredFileBuffer } from "@/lib/files";
import { extractInvoiceData } from "@/lib/invoice-extractor";
import { listFatture } from "@/lib/impianti";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ fatturaId: string }> }
) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }
  await ensureReady();

  const { fatturaId: rawId } = await context.params;
  const fatturaId = Number(rawId);
  if (!fatturaId) return NextResponse.json({ error: "ID fattura non valido" }, { status: 400 });

  const found = await query<{ impianto_id: number; percorso: string | null; nome: string | null }>(
    `SELECT f.impianto_id, d.percorso, d.nome
     FROM fatture f
     LEFT JOIN documenti d ON d.id = f.documento_id
     WHERE f.id = $1`,
    [fatturaId]
  );
  const row = found.rows[0];
  if (!row) return NextResponse.json({ error: "Fattura non trovata" }, { status: 404 });
  if (!row.percorso || !row.nome) {
    return NextResponse.json({ error: "File originale della fattura mancante" }, { status: 400 });
  }

  const bytes = await readStoredFileBuffer(row.percorso);
  const extracted = await extractInvoiceData(row.nome, bytes);

  await query(
    `UPDATE fatture
     SET fornitore = COALESCE($2, fornitore),
         numero = COALESCE($3, numero),
         data = COALESCE($4, data),
         imponibile = COALESCE($5, imponibile),
         iva = COALESCE($6, iva),
         totale = COALESCE($7, totale),
         stato_estrazione = $8,
         note = $9,
         raw_json = $10,
         updated_at = now()
     WHERE id = $1`,
    [
      fatturaId,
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

  if (extracted.voci.length > 0) {
    await query(`DELETE FROM fattura_voci WHERE fattura_id = $1`, [fatturaId]);
    await query(
      `INSERT INTO fattura_voci (fattura_id, ordine, attivita, quantita, prezzo_unitario, costo, iva_percent)
       SELECT $1, u.ordine, u.attivita, u.quantita, u.prezzo_unitario, u.costo, u.iva_percent
       FROM unnest($2::int[], $3::text[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[])
         AS u(ordine, attivita, quantita, prezzo_unitario, costo, iva_percent)`,
      [
        fatturaId,
        extracted.voci.map((_, i) => i),
        extracted.voci.map((v) => v.attivita),
        extracted.voci.map((v) => v.quantita),
        extracted.voci.map((v) => v.prezzo_unitario),
        extracted.voci.map((v) => v.costo),
        extracted.voci.map((v) => v.iva_percent),
      ]
    );
  }

  revalidatePath(`/impianti/${row.impianto_id}`);
  const all = await listFatture(row.impianto_id);
  const fattura = all.find((f) => f.id === fatturaId) || null;
  return NextResponse.json({
    ok: true,
    fattura,
    extractionMessage: extracted.message || null,
  });
}
