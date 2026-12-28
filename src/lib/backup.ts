import { gzipSync } from "zlib";
import { query } from "./db";
import { isR2Configured, uploadToR2 } from "./r2";

// Every table created in bootstrap.ts: a new one must be added here too ("meta" is saved apart).
const TABLES = [
  "users",
  "impianti",
  "interventi",
  "documenti",
  "fatture",
  "fattura_voci",
] as const;

export async function backupDatabaseToR2(force = false) {
  if (!isR2Configured()) return { ok: false, reason: "R2 non configurato" };

  if (!force) {
    const meta = await query<{ valore: string }>(
      `SELECT valore FROM meta WHERE chiave = 'last_r2_backup_at'`
    );
    const last = meta.rows[0]?.valore ? Date.parse(meta.rows[0].valore) : 0;
    if (last && Date.now() - last < 1000 * 60 * 60 * 23) {
      return { ok: true, skipped: true };
    }
  }

  const payload: Record<string, unknown> = { exported_at: new Date().toISOString() };
  for (const table of TABLES) {
    payload[table] = (await query(`SELECT * FROM ${table} ORDER BY id`)).rows;
  }
  payload.meta = (await query(`SELECT * FROM meta ORDER BY chiave`)).rows;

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
