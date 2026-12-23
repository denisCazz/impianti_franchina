"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "./auth";
import { AZIENDE } from "./aziende";
import { emailAdmin } from "./bootstrap";
import { query } from "./db";
import { hashPassword } from "./password";
import type { Ruolo } from "./ruoli";

export type Persona = {
  id: number;
  email: string;
  nome: string;
  ruolo: Ruolo;
  aziende: string[];
  attivo: boolean;
  principale: boolean;
  /** Managed from the shared sign-in (accessi-franchina): here it can only be detached. */
  collegata: boolean;
};

export type PersonaState = { ok: boolean; messaggio: string } | null;

const MIN_PASSWORD = 8;

export async function listPersone(): Promise<Persona[]> {
  await requireAdmin();
  const result = await query<Persona>(
    `SELECT id, email, nome, ruolo, aziende, attivo, email = $1 AS principale, accessi_id IS NOT NULL AS collegata
     FROM users ORDER BY email = $1 DESC, ruolo, nome`,
    [emailAdmin()]
  );
  return result.rows;
}

export async function salvaPersonaAction(_state: PersonaState, formData: FormData): Promise<PersonaState> {
  await requireAdmin();
  const id = Number(formData.get("id")) || null;
  const nome = String(formData.get("nome") || "").trim().slice(0, 120);
  const email = String(formData.get("email") || "").trim().toLowerCase().slice(0, 200);
  const password = String(formData.get("password") || "");
  const ruolo: Ruolo = formData.get("ruolo") === "admin" ? "admin" : "operatore";
  const attivo = formData.get("attivo") === "1";
  const scelte = formData.getAll("aziende").map(String);
  const aziende = ruolo === "admin" ? [] : AZIENDE.filter((name) => scelte.includes(name));

  if (!nome) return { ok: false, messaggio: "Inserisci il nome." };
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return { ok: false, messaggio: "Inserisci un'email valida." };
  if ((!id || password) && password.length < MIN_PASSWORD) {
    return { ok: false, messaggio: `La password deve avere almeno ${MIN_PASSWORD} caratteri.` };
  }
  if (attivo && ruolo === "operatore" && aziende.length === 0) {
    return { ok: false, messaggio: "Abilita almeno una società, altrimenti l'operatore non vede nulla." };
  }
  const dup = await query(`SELECT 1 FROM users WHERE email = $1 AND id IS DISTINCT FROM $2`, [email, id]);
  if (dup.rowCount) return { ok: false, messaggio: "Esiste già una persona con questa email." };

  if (id) {
    // The main admin is tied to the server settings: it cannot be locked out from here.
    const updated = await query(
      `UPDATE users SET nome = $2, email = $3, ruolo = $4, aziende = $5, attivo = $6, password_hash = COALESCE($7, password_hash)
       WHERE id = $1 AND email <> $8 AND accessi_id IS NULL`,
      [id, nome, email, ruolo, aziende, attivo, password ? hashPassword(password) : null, emailAdmin()]
    );
    if (!updated.rowCount) return { ok: false, messaggio: "Questa persona non si modifica da qui." };
  } else {
    await query(
      `INSERT INTO users (nome, email, ruolo, aziende, attivo, password_hash) VALUES ($1, $2, $3, $4, $5, $6)`,
      [nome, email, ruolo, aziende, attivo, hashPassword(password)]
    );
  }
  revalidatePath("/persone");
  return { ok: true, messaggio: id ? `${nome}: modifiche salvate.` : `${nome} può accedere con ${email}.` };
}

export async function eliminaPersonaAction(formData: FormData) {
  const admin = await requireAdmin();
  const id = Number(formData.get("id"));
  if (!id || id === admin.id) return;
  await query(`DELETE FROM users WHERE id = $1 AND email <> $2 AND accessi_id IS NULL`, [id, emailAdmin()]);
  revalidatePath("/persone");
}

// Way back to the local sign-in, also when the shared one is down: the account keeps role, companies
// and its own password, and its open sessions are closed.
export async function scollegaPersonaAction(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("id"));
  if (!id) return;
  await query(`UPDATE users SET accessi_id = NULL, sessioni = sessioni + 1 WHERE id = $1`, [id]);
  revalidatePath("/persone");
}
