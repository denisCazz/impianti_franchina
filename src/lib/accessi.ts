// What the shared sign-in (repo accessi-franchina) may ask this app. It decides who the people are and
// what they may see; accounts, data and checks stay here. The main admin is out of its reach.
import crypto from "crypto";
import { AZIENDE } from "./aziende";
import { emailAdmin } from "./bootstrap";
import { query } from "./db";
import { hashPassword } from "./password";
import { MODULI } from "./ruoli";

/** Message for the admin of Accessi. scollegata: the link was removed here and must be chosen again. */
export class Rifiuto extends Error {
  constructor(message: string, readonly scollegata = false) {
    super(message);
  }
}

type Dati = Record<string, unknown>;

const no = (message: string, scollegata = false): never => {
  throw new Rifiuto(message, scollegata);
};

export async function elenco() {
  const persone = await query(
    `SELECT id, nome, email AS accesso, ruolo, aziende AS societa, attivo, accessi_id AS persona
     FROM users WHERE email <> $1 ORDER BY nome, id`,
    [emailAdmin()]
  );
  return { nome: "Impianti", societa: AZIENDE, moduli: MODULI.map((item) => ({ ...item, base: true })), persone: persone.rows };
}

// Sent again until it gets an answer, so doing it twice must give the same result.
// collega: "nuovo" creates the account, an id takes over an existing one, null updates the linked one.
export async function salva(d: Dati) {
  const persona = Number(d.persona);
  const nome = String(d.nome ?? "").trim().slice(0, 120);
  const utente = String(d.utente ?? "").trim().toLowerCase();
  if (!Number.isInteger(persona) || persona < 1 || !nome || !/^[a-z0-9][a-z0-9._-]{1,59}$/.test(utente)) no("Dati della persona non validi");
  if (d.ruolo !== "admin" && d.ruolo !== "operatore") no("Ruolo non valido");
  const societa = Array.isArray(d.societa) ? d.societa.map(String) : [];
  const aziende = d.ruolo === "admin" ? [] : AZIENDE.filter((name) => societa.includes(name));
  const scelti = Array.isArray(d.moduli) ? d.moduli.map(String) : null;
  const moduli = d.ruolo === "admin" || !scelti ? null : MODULI.map((item) => item.id).filter((modulo) => scelti.includes(modulo));
  const attivo = d.attivo === true;
  if (attivo && d.ruolo === "operatore" && !aziende.length) no("Serve almeno una società");

  let id = (await query<{ id: number }>(`SELECT id FROM users WHERE accessi_id = $1`, [persona])).rows[0]?.id;
  if (!id && d.collega === "nuovo") {
    const email = `${utente}@accessi`;
    const nuovo = await query<{ id: number }>(
      `INSERT INTO users (nome, email, ruolo, aziende, attivo, password_hash, accessi_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT DO NOTHING RETURNING id`,
      // Nobody knows this password: the only way in is Accessi.
      [nome, email, d.ruolo, aziende, attivo, hashPassword(crypto.randomBytes(32).toString("hex")), persona]
    );
    id = nuovo.rows[0]?.id ?? no("Esiste già un account con questo nome: collegalo invece di crearne uno nuovo", true);
  } else if (!id && Number.isInteger(d.collega)) {
    const preso = await query<{ id: number }>(
      `UPDATE users SET accessi_id = $2 WHERE id = $1 AND accessi_id IS NULL AND email <> $3 RETURNING id`,
      [d.collega, persona, emailAdmin()]
    );
    id = preso.rows[0]?.id ?? no("Questo account non c'è più o è già di un'altra persona", true);
  }
  if (!id) no("Persona scollegata da Impianti: scegli di nuovo l'account", true);

  await query(
    `UPDATE users SET nome = $2, ruolo = $3, aziende = $4, attivo = $5, sessioni = sessioni + $6, moduli = $9
     WHERE id = $1 AND accessi_id = $7 AND email <> $8`,
    [id, nome, d.ruolo, aziende, attivo, d.chiudi === true || !attivo ? 1 : 0, persona, emailAdmin(), moduli]
  );
  return { ok: true, id };
}
