import crypto from "crypto";
import { emailAdmin } from "./bootstrap";
import { query } from "./db";

// Who is asking. People of this app are checked every time, so a suspension applies at once;
// the site and the assistant page only let the main admin in. Admins of another app are not admins
// here, unless they are the main admin.
export async function autore(utente: unknown) {
  const u = String(utente ?? "");
  const id = /^impianti:(\d{1,9})(:principale)?$/.exec(u)?.[1];
  if (!id && !/^(sito|autonomo):|:principale$/.test(u)) return null;
  const found = id
    ? await query<{ nome: string }>(`SELECT nome FROM users WHERE id = $1 AND attivo AND ruolo = 'admin'`, [id])
    : await query<{ nome: string }>(`SELECT nome FROM users WHERE email = $1`, [emailAdmin()]);
  return found.rows[0]?.nome ?? null;
}

// The links to files in the chat carry a signed pass, because the phone opens them without the session
// of this app. It is good for one path, for a few hours, and only while its owner is still an admin.
export async function permessoFile(permesso: string | null, percorso: string) {
  const secret = process.env.ASSISTENTE_TOKEN;
  const [payload, sig] = (permesso || "").split(".");
  if (!secret || !payload || !sig) return false;
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  const expected = crypto.createHmac("sha256", secret).update(`file:${payload}`).digest("base64url");
  if (!crypto.timingSafeEqual(digest(sig), digest(expected))) return false;
  try {
    const d = JSON.parse(Buffer.from(payload, "base64url").toString()) as { utente?: unknown; percorso?: unknown; exp?: unknown };
    return d.percorso === percorso && Number(d.exp) > Date.now() && Boolean(await autore(d.utente));
  } catch {
    return false;
  }
}
