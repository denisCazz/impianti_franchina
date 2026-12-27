import fs from "fs/promises";
import path from "path";
import { backupDatabaseToR2 } from "./backup";
import { query } from "./db";
import { listArchiveFiles, listUploadFiles, resolveStored } from "./files";
import { checkPassword, hashPassword } from "./password";

const globalForBoot = globalThis as unknown as { impiantiReady?: Promise<void> };

export function emailAdmin() {
  return (process.env.ADMIN_EMAIL || "admin@franchina.it").trim().toLowerCase();
}

// The main admin always exists, and its password follows ADMIN_PASSWORD:
// to reset it, change the variable and restart.
async function syncAdmin() {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error("ADMIN_PASSWORD mancante");
  const email = emailAdmin();
  const found = await query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE email = $1`, [email]);
  const current = found.rows[0]?.password_hash;
  await query(
    `INSERT INTO users (email, nome, password_hash, ruolo, attivo)
     VALUES ($1, 'Amministrazione Franchina', $2, 'admin', true)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, ruolo = 'admin', attivo = true`,
    [email, current && checkPassword(password, current) ? current : hashPassword(password)]
  );
}

async function setup() {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      nome TEXT NOT NULL,
      password_hash TEXT NOT NULL
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ruolo TEXT NOT NULL DEFAULT 'operatore' CHECK (ruolo IN ('admin', 'operatore'));
    ALTER TABLE users ADD COLUMN IF NOT EXISTS aziende TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS attivo BOOLEAN NOT NULL DEFAULT true;
    -- The person of the shared sign-in (repo accessi-franchina) this account belongs to, if any.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS accessi_id INTEGER UNIQUE;
    -- Raised to close the sessions already open without touching the local password.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS sessioni INTEGER NOT NULL DEFAULT 0;
    -- Modules an operator can open; NULL = all of them.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS moduli TEXT[];
    CREATE TABLE IF NOT EXISTS impianti (
      id SERIAL PRIMARY KEY,
      numero INTEGER,
      nome TEXT NOT NULL,
      tipo TEXT,
      codice TEXT UNIQUE NOT NULL,
      matricola TEXT,
      costruttore TEXT,
      modello TEXT,
      installazione DATE,
      potenza TEXT,
      ubicazione TEXT,
      proprieta TEXT,
      manutentore TEXT,
      contratto TEXT,
      manutenzione DATE,
      manutenzione_note TEXT,
      verifica DATE,
      verifica_note TEXT,
      certificazione DATE,
      certificazione_note TEXT,
      note TEXT NOT NULL DEFAULT '',
      gruppo TEXT NOT NULL DEFAULT 'impianto',
      azienda TEXT,
      sezione TEXT,
      cartelle TEXT[] NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS interventi (
      id SERIAL PRIMARY KEY,
      impianto_id INTEGER NOT NULL REFERENCES impianti(id) ON DELETE CASCADE,
      data DATE,
      descrizione TEXT NOT NULL,
      origine TEXT NOT NULL DEFAULT 'manuale',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE interventi ADD COLUMN IF NOT EXISTS autore TEXT;
    CREATE TABLE IF NOT EXISTS documenti (
      id SERIAL PRIMARY KEY,
      impianto_id INTEGER REFERENCES impianti(id) ON DELETE SET NULL,
      percorso TEXT UNIQUE NOT NULL,
      nome TEXT NOT NULL,
      cartella TEXT,
      bytes INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS documenti_impianto_id_idx ON documenti (impianto_id);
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
    CREATE TABLE IF NOT EXISTS meta (
      chiave TEXT PRIMARY KEY,
      valore TEXT NOT NULL
    );
  `);

  await syncAdmin();

  await syncDocuments();
  backupDatabaseToR2(false).catch((error) => console.error("Backup non riuscito", error));
}

function folderOwner(relative: string, folders: Array<{ cartella: string; id: number }>) {
  for (const folder of folders) {
    if (relative === folder.cartella || relative.startsWith(`${folder.cartella}/`)) return folder;
  }
  return null;
}

async function syncDocuments() {
  const impianti = await query<{ id: number; codice: string; cartelle: string[] }>(
    `SELECT id, codice, cartelle FROM impianti`
  );
  const byCodice = new Map(impianti.rows.map((row) => [row.codice, row.id]));
  const folders = impianti.rows
    .flatMap((row) => row.cartelle.map((cartella) => ({ cartella, id: row.id })))
    .sort((a, b) => b.cartella.length - a.cartella.length);

  const percorsi: string[] = [];
  const impiantoIds: Array<number | null> = [];
  const nomi: string[] = [];
  const cartelle: string[] = [];
  const sizes: number[] = [];

  for (const relative of await listArchiveFiles()) {
    const normalized = relative.replaceAll("\\", "/");
    const percorso = `archivio/${normalized}`;
    const owner = folderOwner(normalized, folders);
    const dir = path.posix.dirname(normalized);
    const base = owner ? path.posix.dirname(owner.cartella) : "";
    const cartella = base && base !== "." ? path.posix.relative(base, dir) : dir;
    const stat = await fs.stat(resolveStored(percorso));
    percorsi.push(percorso);
    impiantoIds.push(owner?.id ?? null);
    nomi.push(path.posix.basename(normalized));
    cartelle.push(cartella === "." ? "" : cartella);
    sizes.push(stat.size);
  }

  // nome is only set on first insert: names edited in the app survive the sync at startup.
  if (percorsi.length > 0) {
    await query(
      `INSERT INTO documenti (impianto_id, percorso, nome, cartella, bytes)
       SELECT * FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::int[])
       ON CONFLICT (percorso) DO UPDATE
       SET impianto_id = EXCLUDED.impianto_id, cartella = EXCLUDED.cartella, bytes = EXCLUDED.bytes`,
      [impiantoIds, percorsi, nomi, cartelle, sizes]
    );
  }

  const present = new Set(percorsi);
  const uploads = await listUploadFiles();
  for (const relative of uploads) {
    const normalized = relative.replaceAll("\\", "/");
    const percorso = `uploads/${normalized}`;
    present.add(percorso);
    const parts = normalized.split("/");
    const isFattura = parts[0] === "fatture" && parts.length >= 3;
    const codice = isFattura ? parts[1] : parts[0];
    const impiantoId = byCodice.get(codice) ?? null;
    const cartella = isFattura ? "Fatture" : "Caricati dall'archivio";
    const stat = await fs.stat(resolveStored(percorso));
    await query(
      `INSERT INTO documenti (impianto_id, percorso, nome, cartella, bytes)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (percorso) DO UPDATE
       SET bytes = EXCLUDED.bytes`,
      [impiantoId, percorso, path.posix.basename(normalized), cartella, stat.size]
    );
  }

  // Rows of files that are gone are removed, but an empty folder means the disk is not there
  // (volume not mounted): deleting then would lose the links to invoices and maintenance.
  for (const [prefix, found] of [["archivio/", percorsi.length], ["uploads/", uploads.length]] as const) {
    if (!found) continue;
    await query(
      `DELETE FROM documenti WHERE starts_with(percorso, $1) AND NOT (percorso = ANY($2::text[]))`,
      [prefix, [...present]]
    );
  }
}

export function ensureReady() {
  if (!globalForBoot.impiantiReady) {
    globalForBoot.impiantiReady = setup().catch((error) => {
      globalForBoot.impiantiReady = undefined;
      throw error;
    });
  }
  return globalForBoot.impiantiReady;
}
