import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { adminOnly } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { descrizioneFattura } from "@/lib/fatture";
import { listFatture } from "@/lib/impianti";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ fatturaId: string }> }
) {
  const denied = await adminOnly();
  if (denied) return denied;
  await ensureReady();

  const { fatturaId: rawId } = await context.params;
  const fatturaId = Number(rawId);
  if (!fatturaId) return NextResponse.json({ error: "ID fattura non valido" }, { status: 400 });

  const found = await query<{ impianto_id: number }>(`SELECT impianto_id FROM fatture WHERE id = $1`, [fatturaId]);
  const impiantoId = found.rows[0]?.impianto_id;
  if (!impiantoId) return NextResponse.json({ error: "Fattura non trovata" }, { status: 404 });

  const all = await listFatture(impiantoId);
  const fattura = all.find((f) => f.id === fatturaId);
  if (!fattura) return NextResponse.json({ error: "Fattura non trovata" }, { status: 404 });

  const inserted = await query<{
    id: number;
    impianto_id: number;
    data: string | null;
    descrizione: string;
    origine: string;
    created_at: string;
  }>(
    `INSERT INTO interventi (impianto_id, data, descrizione, origine)
     VALUES ($1, $2, $3, 'manuale')
     RETURNING *`,
    [impiantoId, fattura.data, descrizioneFattura(fattura)]
  );

  revalidatePath(`/impianti/${impiantoId}`);
  return NextResponse.json({ ok: true, intervento: inserted.rows[0] });
}
