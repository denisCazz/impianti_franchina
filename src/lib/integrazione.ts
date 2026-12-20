import crypto from "crypto";
import type { NextRequest } from "next/server";

// Shared secret with the admin site (sito-franchina). Without it the endpoint stays closed.
export function integrazioneError(request: NextRequest): { error: string; status: number } | null {
  const expected = process.env.INTEGRAZIONE_TOKEN;
  if (!expected) return { error: "Integrazione non configurata (INTEGRAZIONE_TOKEN mancante)", status: 503 };
  const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  if (!crypto.timingSafeEqual(digest(given), digest(expected))) return { error: "Non autorizzato", status: 401 };
  return null;
}

export function testo(value: unknown, max = 500) {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, max) : "";
  return text || null;
}

export function dataIso(value: unknown) {
  const text = testo(value, 10);
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(text) ? text : null;
}
