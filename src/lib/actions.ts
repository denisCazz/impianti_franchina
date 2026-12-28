"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { SESSION_COOKIE, apriSessione, requireAdmin, requireImpianto } from "./auth";
import { emailAdmin, ensureReady } from "./bootstrap";
import { erroreCodice, segretoCodice } from "./codice";
import { query } from "./db";
import { saveStoredFile } from "./files";
import { checkPassword } from "./password";
import { AZIENDE, SEZIONI } from "./aziende";

function clean(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  return text || null;
}

function cleanDate(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  return text;
}

// Basic brute-force brake on the login, per IP.
const globalForLogin = globalThis as unknown as { loginFails?: Map<string, { n: number; t: number }> };
const fails = (globalForLogin.loginFails ??= new Map());

// codice: the password is right, now the page asks for the phone code and sends everything again.
export async function loginAction(formData: FormData): Promise<{ error?: string; codice?: boolean }> {
  await ensureReady();
  // The proxy writes the last address; earlier ones can be made up by the caller.
  const ip = (await headers()).get("x-forwarded-for")?.split(",").pop()?.trim() || "local";
  const f = fails.get(ip) || { n: 0, t: 0 };
  const recente = Date.now() - f.t < 10 * 60_000;
  if (f.n >= 8 && recente) return { error: "Troppi tentativi. Riprova tra 10 minuti." };

  const given = String(formData.get("email") || "").trim().toLowerCase();
  // "admin" is accepted as a short name for the main account, as on the site.
  const email = given === "admin" ? emailAdmin() : given;
  const password = String(formData.get("password") || "");
  const found = await query<{ id: number; password_hash: string }>(
    `SELECT id, password_hash FROM users WHERE email = $1 AND attivo`,
    [email]
  );
  const user = found.rows[0];
  if (!user || !checkPassword(password, user.password_hash)) {
    fails.set(ip, { n: recente ? f.n + 1 : 1, t: Date.now() });
    return { error: "Email o password non validi." };
  }
  fails.delete(ip);
  if (email === emailAdmin() && segretoCodice()) {
    const codice = String(formData.get("codice") || "");
    if (!codice) return { codice: true };
    const error = erroreCodice(codice);
    if (error) return { codice: true, error };
  }
  await apriSessione(user);
  redirect("/");
}

export async function logoutAction() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}

export async function createImpiantoAction(_state: { error: string } | null, formData: FormData) {
  await requireAdmin();
  await ensureReady();
  const azienda = String(formData.get("azienda") || "");
  const sezione = String(formData.get("sezione") || "");
  const nome = clean(formData.get("nome"));
  const matricola = clean(formData.get("matricola"));
  if (!AZIENDE.includes(azienda)) return { error: "Scegli l'azienda." };
  if (!SEZIONI.includes(sezione)) return { error: "Scegli la categoria." };
  if (!nome) return { error: "Inserisci il nome dell'impianto." };
  if (matricola) {
    const dup = await query(`SELECT 1 FROM impianti WHERE upper(matricola) = upper($1)`, [matricola]);
    if (dup.rowCount) return { error: `Esiste già un impianto con matricola ${matricola}.` };
  }
  const codice = `IMP-${Date.now().toString(36).toUpperCase()}`;
  const created = await query<{ id: number }>(
    `INSERT INTO impianti (numero, nome, tipo, matricola, codice, gruppo, azienda, sezione)
     VALUES (
       (SELECT coalesce(max(numero), 0) + 1 FROM impianti WHERE azienda = $5 AND sezione = $6),
       $1, $2, $3, $4, 'impianto', $5, $6
     )
     RETURNING id`,
    [nome, clean(formData.get("tipo")), matricola, codice, azienda, sezione]
  );
  const id = created.rows[0].id;
  revalidatePath("/");
  redirect(`/impianti/${id}`);
}

export async function saveImpiantoAction(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("id"));
  if (!id) throw new Error("Impianto mancante");
  const sezione = String(formData.get("sezione") || "");
  await query(
    `UPDATE impianti SET
      nome = $2,
      tipo = $3,
      sezione = COALESCE($4, sezione),
      matricola = $5,
      costruttore = $6,
      modello = $7,
      installazione = $8,
      potenza = $9,
      ubicazione = $10,
      proprieta = $11,
      manutentore = $12,
      contratto = $13,
      manutenzione = $14,
      manutenzione_note = $15,
      verifica = $16,
      verifica_note = $17,
      certificazione = $18,
      certificazione_note = $19,
      updated_at = now()
    WHERE id = $1`,
    [
      id,
      clean(formData.get("nome")) || "Impianto",
      clean(formData.get("tipo")),
      SEZIONI.includes(sezione) ? sezione : null,
      clean(formData.get("matricola")),
      clean(formData.get("costruttore")),
      clean(formData.get("modello")),
      cleanDate(formData.get("installazione")),
      clean(formData.get("potenza")),
      clean(formData.get("ubicazione")),
      clean(formData.get("proprieta")),
      clean(formData.get("manutentore")),
      clean(formData.get("contratto")),
      cleanDate(formData.get("manutenzione")),
      clean(formData.get("manutenzione_note")),
      cleanDate(formData.get("verifica")),
      clean(formData.get("verifica_note")),
      cleanDate(formData.get("certificazione")),
      clean(formData.get("certificazione_note")),
    ]
  );
  revalidatePath("/");
  revalidatePath(`/impianti/${id}`);
}

export async function saveNoteAction(formData: FormData) {
  const id = Number(formData.get("id"));
  await requireImpianto(id, "note");
  const note = String(formData.get("note") || "");
  await query(`UPDATE impianti SET note = $2, updated_at = now() WHERE id = $1`, [id, note]);
  revalidatePath(`/impianti/${id}`);
}

export async function addInterventoAction(formData: FormData) {
  const id = Number(formData.get("id"));
  const user = await requireImpianto(id, "interventi");
  const descrizione = String(formData.get("descrizione") || "").trim();
  if (!descrizione) return;
  await query(
    `INSERT INTO interventi (impianto_id, data, descrizione, origine, autore) VALUES ($1, $2, $3, 'manuale', $4)`,
    [id, cleanDate(formData.get("data")), descrizione, user.nome]
  );
  revalidatePath(`/impianti/${id}`);
}

export async function deleteInterventoAction(formData: FormData) {
  const id = Number(formData.get("id"));
  const impiantoId = Number(formData.get("impianto_id"));
  await requireImpianto(impiantoId, "interventi");
  await query(`DELETE FROM interventi WHERE id = $1 AND impianto_id = $2 AND origine = 'manuale'`, [id, impiantoId]);
  revalidatePath(`/impianti/${impiantoId}`);
}

export async function uploadFileAction(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("id"));
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return;
  if (file.size > 40 * 1024 * 1024) throw new Error("File troppo grande");
  const found = await query<{ codice: string }>(`SELECT codice FROM impianti WHERE id = $1`, [id]);
  const codice = found.rows[0]?.codice;
  if (!codice) throw new Error("Impianto mancante");
  const bytes = Buffer.from(await file.arrayBuffer());
  const saved = await saveStoredFile("uploads", codice, file.name, bytes);
  await query(
    `INSERT INTO documenti (impianto_id, percorso, nome, cartella, bytes)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (percorso) DO UPDATE SET bytes = EXCLUDED.bytes, nome = EXCLUDED.nome`,
    [id, saved.percorso, file.name, "Caricati dall'app", bytes.length]
  );
  revalidatePath(`/impianti/${id}`);
}
