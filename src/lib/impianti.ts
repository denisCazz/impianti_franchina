import { AZIENDE, SEZIONI } from "./aziende";
import { ensureReady } from "./bootstrap";
import { query } from "./db";
import type { Documento, Fattura, FatturaVoce, Intervento, Impianto } from "./types";

// aziende: the companies to include, or null for all of them (see aziendeVisibili).
export async function listImpianti(aziende: string[] | null) {
  await ensureReady();
  const result = await query<Impianto & { documenti: number; foto: number }>(
    `
    SELECT v.*,
      count(d.id)::int AS documenti,
      count(d.id) FILTER (WHERE d.nome ~* '\\.(jpe?g|png|webp|gif)$')::int AS foto
    FROM impianti v
    LEFT JOIN documenti d ON d.impianto_id = v.id
    WHERE $3::text[] IS NULL OR v.azienda = ANY($3::text[])
    GROUP BY v.id
    ORDER BY array_position($1::text[], v.azienda) NULLS LAST,
      array_position($2::text[], v.sezione) NULLS LAST,
      CASE WHEN v.gruppo = 'archivio' THEN 1 ELSE 0 END,
      v.numero NULLS LAST,
      v.nome
  `,
    [AZIENDE, SEZIONI, aziende]
  );
  return result.rows;
}

export async function getImpianto(id: number) {
  await ensureReady();
  const result = await query<Impianto>(`SELECT * FROM impianti WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function listInterventi(impiantoId: number) {
  const result = await query<Intervento>(
    `SELECT * FROM interventi WHERE impianto_id = $1 ORDER BY data DESC NULLS LAST, id DESC`,
    [impiantoId]
  );
  return result.rows;
}

export async function listDocumenti(impiantoId: number) {
  const result = await query<Documento>(
    `SELECT id, impianto_id, percorso, nome, cartella, bytes
     FROM documenti
     WHERE impianto_id = $1 AND COALESCE(cartella, '') <> 'Fatture'
     ORDER BY cartella, nome`,
    [impiantoId]
  );
  return result.rows;
}

export async function listFatture(impiantoId: number): Promise<Fattura[]> {
  const fattureRes = await query<{
    id: number;
    impianto_id: number;
    documento_id: number | null;
    documento_nome: string | null;
    fornitore: string | null;
    numero: string | null;
    data: string | null;
    imponibile: string | number | null;
    iva: string | number | null;
    totale: string | number | null;
    stato_estrazione: Fattura["stato_estrazione"];
    note: string;
    created_at: string;
  }>(
    `SELECT f.id, f.impianto_id, f.documento_id, d.nome AS documento_nome,
            f.fornitore, f.numero, f.data,
            f.imponibile::float8 AS imponibile,
            f.iva::float8 AS iva,
            f.totale::float8 AS totale,
            f.stato_estrazione, f.note, f.created_at
     FROM fatture f
     LEFT JOIN documenti d ON d.id = f.documento_id
     WHERE f.impianto_id = $1
     ORDER BY f.data DESC NULLS LAST, f.id DESC`,
    [impiantoId]
  );

  if (fattureRes.rows.length === 0) return [];

  const ids = fattureRes.rows.map((r) => r.id);
  const vociRes = await query<{
    id: number;
    fattura_id: number;
    ordine: number;
    attivita: string;
    quantita: number | null;
    prezzo_unitario: number | null;
    costo: number;
    iva_percent: number | null;
  }>(
    `SELECT id, fattura_id, ordine, attivita,
            quantita::float8 AS quantita,
            prezzo_unitario::float8 AS prezzo_unitario,
            costo::float8 AS costo,
            iva_percent::float8 AS iva_percent
     FROM fattura_voci
     WHERE fattura_id = ANY($1::int[])
     ORDER BY ordine, id`,
    [ids]
  );

  const byFattura = new Map<number, FatturaVoce[]>();
  for (const row of vociRes.rows) {
    const list = byFattura.get(row.fattura_id) || [];
    list.push(row);
    byFattura.set(row.fattura_id, list);
  }

  return fattureRes.rows.map((f) => ({
    ...f,
    imponibile: f.imponibile === null ? null : Number(f.imponibile),
    iva: f.iva === null ? null : Number(f.iva),
    totale: f.totale === null ? null : Number(f.totale),
    voci: byFattura.get(f.id) || [],
  }));
}

export async function listLooseDocumenti() {
  await ensureReady();
  const result = await query<Documento>(
    `SELECT id, impianto_id, percorso, nome, cartella, bytes FROM documenti WHERE impianto_id IS NULL ORDER BY cartella, nome`
  );
  return result.rows;
}
