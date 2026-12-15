import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { gzipSync } from "zlib";
import { ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Pool, types } from "pg";

types.setTypeParser(1082, (value) => value);

const ROOT = path.resolve(import.meta.dirname, "..");

for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const eq = trimmed.indexOf("=");
  if (eq === -1) continue;
  const k = trimmed.slice(0, eq).trim();
  const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  if (!(k in process.env)) process.env[k] = v;
}

const WITH_ARCHIVE = process.argv.includes("--with-archive");

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const s3 = new S3Client({
  region: "auto",
  maxAttempts: 5,
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});
const bucket = process.env.R2_BUCKET;
const P = (process.env.R2_PREFIX || "").replace(/^\/+|\/+$/g, "");
const k = (key) => (P ? `${P}/${key}` : key);

await pool.query(`
  CREATE TABLE IF NOT EXISTS fatture (
    id SERIAL PRIMARY KEY,
    impianto_id INTEGER NOT NULL REFERENCES impianti(id) ON DELETE CASCADE,
    documento_id INTEGER REFERENCES documenti(id) ON DELETE SET NULL,
    fornitore TEXT,
    numero TEXT,
    data DATE,
    imponibile NUMERIC(12, 2),
    iva NUMERIC(12, 2),
    totale NUMERIC(12, 2),
    stato_estrazione TEXT NOT NULL DEFAULT 'manuale',
    note TEXT NOT NULL DEFAULT '',
    raw_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS fattura_voci (
    id SERIAL PRIMARY KEY,
    fattura_id INTEGER NOT NULL REFERENCES fatture(id) ON DELETE CASCADE,
    ordine INTEGER NOT NULL DEFAULT 0,
    attivita TEXT NOT NULL,
    quantita NUMERIC(10, 2),
    prezzo_unitario NUMERIC(12, 2),
    costo NUMERIC(12, 2) NOT NULL DEFAULT 0,
    iva_percent NUMERIC(5, 2),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`);

const [impianti, interventi, documenti, fatture, fatturaVoci] = await Promise.all([
  pool.query(`SELECT * FROM impianti ORDER BY id`),
  pool.query(`SELECT * FROM interventi ORDER BY id`),
  pool.query(`SELECT * FROM documenti ORDER BY id`),
  pool.query(`SELECT * FROM fatture ORDER BY id`),
  pool.query(`SELECT * FROM fattura_voci ORDER BY id`),
]);

const gz = gzipSync(
  Buffer.from(
    JSON.stringify({
      exported_at: new Date().toISOString(),
      impianti: impianti.rows,
      interventi: interventi.rows,
      documenti: documenti.rows,
      fatture: fatture.rows,
      fattura_voci: fatturaVoci.rows,
    }),
    "utf8"
  )
);

const day = new Date().toISOString().slice(0, 10);
await Promise.all([
  s3.send(new PutObjectCommand({ Bucket: bucket, Key: k(`backups/db-${day}.json.gz`), Body: gz, ContentType: "application/gzip" })),
  s3.send(new PutObjectCommand({ Bucket: bucket, Key: k(`backups/latest.json.gz`), Body: gz, ContentType: "application/gzip" })),
]);

await pool.query(
  `INSERT INTO meta (chiave, valore) VALUES ('last_r2_backup_at', $1)
   ON CONFLICT (chiave) DO UPDATE SET valore = EXCLUDED.valore`,
  [new Date().toISOString()]
);
console.log(`DB snapshot salvato su R2: backups/db-${day}.json.gz (${gz.length} bytes, ${impianti.rows.length} impianti, ${documenti.rows.length} documenti)`);

if (WITH_ARCHIVE) {
  const archiveRoot = process.env.STORAGE_ROOT || path.join(ROOT, "storage/documenti");
  const files = [];
  async function walk(dir, prefix = "") {
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name.startsWith("~$")) continue;
      if (/^(thumbs\.db|desktop\.ini)$/i.test(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, rel);
      else if (entry.isFile()) files.push({ rel, full });
    }
  }
  await walk(archiveRoot);
  const existingKeys = new Set();
  let token;
  do {
    const listed = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: k("archivio/"), ContinuationToken: token })
    );
    for (const obj of listed.Contents || []) {
      if (obj.Key) existingKeys.add(obj.Key);
    }
    token = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (token);

  let i = 0;
  let uploaded = 0;
  let skipped = 0;
  async function worker() {
    while (i < files.length) {
      const f = files[i++];
      const key = k(`archivio/${f.rel.replaceAll("\\", "/")}`);
      if (existingKeys.has(key)) {
        skipped++;
        continue;
      }
      const body = await fsp.readFile(f.full);
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body }));
          break;
        } catch (err) {
          if (attempt === 5) throw err;
          await new Promise((r) => setTimeout(r, 1000 * attempt));
        }
      }
      uploaded++;
      if ((uploaded + skipped) % 50 === 0 || uploaded + skipped === files.length) {
        console.log(`Archivio R2: ${uploaded + skipped}/${files.length} (caricati: ${uploaded}, già presenti: ${skipped})`);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(`Archivio R2 completato: ${files.length} file (caricati ora: ${uploaded}, già presenti: ${skipped})`);
}

await pool.end();
