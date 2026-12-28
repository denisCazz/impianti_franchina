import crypto from "crypto";

// Second step for the main admin: the 6 digits of the authenticator app (TOTP, RFC 6238).
// ADMIN_TOTP is the same in every Franchina app, so the phone has one entry. Without it, the password is enough.

export function segretoCodice() {
  const segreto = (process.env.ADMIN_TOTP || "").replace(/[\s=-]/g, "").toUpperCase();
  // A mistyped value closes the admin login: better than staying open while looking protected.
  if (segreto && !/^[A-Z2-7]{32,}$/.test(segreto)) throw new Error("ADMIN_TOTP non valido: openssl rand 20 | base32");
  return segreto;
}

function cifre(passo: number) {
  const bit = [...segretoCodice()].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const chiave = Buffer.from((bit.match(/.{8}/g) || []).map((b) => parseInt(b, 2)));
  const n = Buffer.alloc(8);
  n.writeBigUInt64BE(BigInt(passo));
  const h = crypto.createHmac("sha1", chiave).update(n).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
}

// One limit for all addresses: whoever gets here already knows the password.
const MASSIMO = 5;
const FINESTRA_MS = 10 * 60_000;
const globalForCodice = globalThis as unknown as { codiceAdmin?: { sbagliati: number[]; ultimo: number } };
const stato = (globalForCodice.codiceAdmin ??= { sbagliati: [], ultimo: 0 });

// The error to show, or null when the code is right. Each code works only once.
export function erroreCodice(dato: string) {
  const ora = Date.now();
  const passo = Math.floor(ora / 30_000);
  const codice = dato.replace(/\s/g, "");
  stato.sbagliati = stato.sbagliati.filter((t) => ora - t < FINESTRA_MS);
  if (stato.sbagliati.length >= MASSIMO) return "Troppi codici sbagliati. Riprova tra 10 minuti.";
  if (/^\d{6}$/.test(codice)) {
    for (const p of [passo - 1, passo, passo + 1]) {
      if (p > stato.ultimo && crypto.timingSafeEqual(Buffer.from(cifre(p)), Buffer.from(codice))) {
        stato.ultimo = p;
        stato.sbagliati = [];
        return null;
      }
    }
  }
  stato.sbagliati.push(ora);
  console.warn("Codice admin sbagliato, password giusta");
  return "Codice non valido. Usa quello che vedi adesso sul telefono.";
}
