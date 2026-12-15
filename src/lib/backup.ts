import { gzipSync } from "zlib";
import { query } from "./db";
import { isR2Configured, uploadToR2 } from "./r2";

export async function backupDatabaseToR2(force = false) {
  if (!isR2Configured()) return { ok: false, reason: "R2 non configurato" };

  if (!force) {
    const meta = await query<{ valore: string }>(
      `SELECT valore FROM meta WHERE chiave = 'last_r2_backup_at'`
    );
    const last = meta.rows[0]?.valore ? Date.parse(meta.rows[0].valore) : 0;
    if (last && Date.now() - last < 1000 * 60 * 60 * 24) {
      return { ok: true, skipped: true };
    }
  }

  const [impianti, interventi, documenti, fatture, fatturaVoci] = await Promise.all([
    query(`SELECT * FROM impianti ORDER BY id`),
    query(`SELECT * FROM interventi ORDER BY id`),
    query(`SELECT * FROM documenti ORDER BY id`),
    query(`SELECT * FROM fatture ORDER BY id`),
    query(`SELECT * FROM fattura_voci ORDER BY id`),
  ]);

  const payload = {
    exported_at: new Date().toISOString(),
    impianti: impianti.rows,
    interventi: interventi.rows,
    documenti: documenti.rows,
    fatture: fatture.rows,
    fattura_voci: fatturaVoci.rows,
  };

  const gz = gzipSync(Buffer.from(JSON.stringify(payload), "utf8"));
  const day = new Date().toISOString().slice(0, 10);

  await Promise.all([
    uploadToR2(`backups/db-${day}.json.gz`, gz, "application/gzip"),
    uploadToR2(`backups/latest.json.gz`, gz, "application/gzip"),
  ]);

  await query(
    `INSERT INTO meta (chiave, valore) VALUES ('last_r2_backup_at', $1)
     ON CONFLICT (chiave) DO UPDATE SET valore = EXCLUDED.valore`,
    [new Date().toISOString()]
  );

  return { ok: true, key: `backups/db-${day}.json.gz`, bytes: gz.length };
}
