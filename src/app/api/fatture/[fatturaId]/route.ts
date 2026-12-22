import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { adminOnly } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { eliminaFattura, inserisciVoci } from "@/lib/fatture";
import { listFatture } from "@/lib/impianti";

export const dynamic = "force-dynamic";

type VoceInput = {
  attivita: string;
  quantita?: number | null;
  prezzo_unitario?: number | null;
  costo: number;
  iva_percent?: number | null;
};

function cleanStr(v: unknown) {
  const s = String(v ?? "").trim();
  return s || null;
}

function cleanNum(v: unknown) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function cleanDate(v: unknown) {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ fatturaId: string }> }
) {
  const denied = await adminOnly();
  if (denied) return denied;
  await ensureReady();

  const { fatturaId: rawId } = await context.params;
  const fatturaId = Number(rawId);
  if (!fatturaId) return NextResponse.json({ error: "ID fattura non valido" }, { status: 400 });

  const existing = await query<{ impianto_id: number }>(
    `SELECT impianto_id FROM fatture WHERE id = $1`,
    [fatturaId]
  );
  const impiantoId = existing.rows[0]?.impianto_id;
  if (!impiantoId) return NextResponse.json({ error: "Fattura non trovata" }, { status: 404 });

  const body = (await request.json()) as {
    fornitore?: string | null;
    numero?: string | null;
    data?: string | null;
    imponibile?: number | string | null;
    iva?: number | string | null;
    totale?: number | string | null;
    note?: string;
    voci?: VoceInput[];
  };

  await query(
    `UPDATE fatture
     SET fornitore = $2,
         numero = $3,
         data = $4,
         imponibile = $5,
         iva = $6,
         totale = $7,
         note = $8,
         updated_at = now()
     WHERE id = $1`,
    [
      fatturaId,
      cleanStr(body.fornitore),
      cleanStr(body.numero),
      cleanDate(body.data),
      cleanNum(body.imponibile),
      cleanNum(body.iva),
      cleanNum(body.totale),
      String(body.note ?? ""),
    ]
  );

  if (Array.isArray(body.voci)) {
    await query(`DELETE FROM fattura_voci WHERE fattura_id = $1`, [fatturaId]);
    const valid = body.voci
      .map((v) => ({
        attivita: String(v.attivita ?? "").trim(),
        quantita: cleanNum(v.quantita),
        prezzo_unitario: cleanNum(v.prezzo_unitario),
        costo: cleanNum(v.costo) ?? 0,
        iva_percent: cleanNum(v.iva_percent),
      }))
      .filter((v) => v.attivita.length > 0);

    await inserisciVoci(fatturaId, valid);
  }

  revalidatePath(`/impianti/${impiantoId}`);
  const all = await listFatture(impiantoId);
  const updated = all.find((f) => f.id === fatturaId) || null;
  return NextResponse.json({ ok: true, fattura: updated });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ fatturaId: string }> }
) {
  const denied = await adminOnly();
  if (denied) return denied;
  await ensureReady();

  const { fatturaId: rawId } = await context.params;
  const fatturaId = Number(rawId);
  if (!fatturaId) return NextResponse.json({ error: "ID fattura non valido" }, { status: 400 });

  const impiantoId = await eliminaFattura(fatturaId);
  if (!impiantoId) return NextResponse.json({ error: "Fattura non trovata" }, { status: 404 });

  revalidatePath("/");
  revalidatePath(`/impianti/${impiantoId}`);
  return NextResponse.json({ ok: true });
}
