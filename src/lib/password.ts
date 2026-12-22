import crypto from "crypto";

// New hashes: scrypt with a per-user salt ("scrypt:salt:hash", hex).
export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  return `scrypt:${salt}:${crypto.scryptSync(password, salt, 32).toString("hex")}`;
}

export function checkPassword(password: string, stored: string) {
  if (stored.startsWith("scrypt:")) {
    const [, salt, hash] = stored.split(":");
    if (!salt || !hash) return false;
    return same(crypto.scryptSync(password, salt, 32), Buffer.from(hash, "hex"));
  }
  // Hashes saved before the roles were introduced (fixed-prefix SHA-256).
  return same(Buffer.from(crypto.createHash("sha256").update(`franchina:${password}`).digest("hex")), Buffer.from(stored));
}

function same(left: Buffer, right: Buffer) {
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
