import { query } from "./db";
import { deleteStoredFile, saveStoredFile } from "./files";
import type { ExtractedInvoice, ExtractedVoce } from "./invoice-extractor";
import type { Fattura } from "./types";

export function euro(n: number) {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(n);
}

export async function inserisciVoci(fatturaId: number, voci: ExtractedVoce[]) {
  if (!voci.length) return;
  await query(
    `INSERT INTO fattura_voci (fattura_id, ordine, attivita, quantita, prezzo_unitario, costo, iva_percent)
     SELECT $1, u.ordine, u.attivita, u.quantita, u.prezzo_unitario, u.costo, u.iva_percent
     FROM unnest($2::int[], $3::text[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[])
       AS u(ordine, attivita, quantita, prezzo_unitario, costo, iva_percent)`,
    [
      fatturaId,
      voci.map((_, i) => i),
      voci.map((v) => v.attivita),
      voci.map((v) => v.quantita),
      voci.map((v) => v.prezzo_unitario),
      voci.map((v) => v.costo),
      voci.map((v) => v.iva_percent),
    ]
  );
}

// Stores the invoice of a plant: the original file (when there is one), its data and its lines.
export async function salvaFattura(
  impianto: { id: number; codice: string },
  dati: ExtractedInvoice,
  file?: { nome: string; bytes: Buffer }
) {
  let documentoId: number | null = null;
  if (file) {
    const saved = await saveStoredFile("fatture", impianto.codice, file.nome, file.bytes);
    const doc = await query<{ id: number }>(
      `INSERT INTO documenti (impianto_id, percorso, nome, cartella, bytes)
       VALUES ($1, $2, $3, 'Fatture', $4)
       ON CONFLICT (percorso) DO UPDATE SET bytes = EXCLUDED.bytes, nome = EXCLUDED.nome
       RETURNING id`,
      [impianto.id, saved.percorso, file.nome, file.bytes.length]
    );
    documentoId = doc.rows[0].id;
  }
  const created = await query<{ id: number }>(
    `INSERT INTO fatture (
       impianto_id, documento_id, fornitore, numero, data,
       imponibile, iva, totale, stato_estrazione, note, raw_json
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      impianto.id,
      documentoId,
      dati.fornitore,
      dati.numero,
      dati.data,
      dati.imponibile,
      dati.iva,
      dati.totale,
      dati.stato,
      dati.message || "",
      dati.raw ? JSON.stringify(dati.raw) : null,
    ]
  );
  await inserisciVoci(created.rows[0].id, dati.voci);
  return created.rows[0].id;
}

// Deletes the invoice and its file; returns the plant it belonged to.
export async function eliminaFattura(fatturaId: number) {
  const found = await query<{ impianto_id: number; documento_id: number | null; percorso: string | null }>(
    `SELECT f.impianto_id, f.documento_id, d.percorso
     FROM fatture f
     LEFT JOIN documenti d ON d.id = f.documento_id
     WHERE f.id = $1`,
    [fatturaId]
  );
  const row = found.rows[0];
  if (!row) return null;
  await query(`DELETE FROM fatture WHERE id = $1`, [fatturaId]);
  if (row.documento_id && row.percorso && !row.percorso.startsWith("archivio/")) {
    await deleteStoredFile(row.percorso).catch(() => {});
    await query(`DELETE FROM documenti WHERE id = $1`, [row.documento_id]);
  }
  return row.impianto_id;
}

// One-line description used when an invoice becomes an entry of the maintenance log.
export function descrizioneFattura(fattura: Fattura) {
  const voci =
    fattura.voci.length > 0
      ? fattura.voci.map((v) => `${v.attivita} (${euro(v.costo)})`).join("; ")
      : fattura.documento_nome || "Fattura manutenzione";
  return [
    fattura.fornitore,
    fattura.numero ? `Fatt. ${fattura.numero}` : null,
    voci,
    fattura.totale !== null ? `Tot. ${euro(fattura.totale)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
