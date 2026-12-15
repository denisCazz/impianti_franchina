import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { listFatture } from "@/lib/impianti";

export const dynamic = "force-dynamic";

function euro(n: number) {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(n);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ fatturaId: string }> }
) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }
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

  const summaryVoci =
    fattura.voci.length > 0
      ? fattura.voci.map((v) => `${v.attivita} (${euro(v.costo)})`).join("; ")
      : fattura.documento_nome || "Fattura manutenzione";

  const parts = [
    fattura.fornitore ? `${fattura.fornitore}` : null,
    fattura.numero ? `Fatt. ${fattura.numero}` : null,
    summaryVoci,
    fattura.totale !== null ? `Tot. ${euro(fattura.totale)}` : null,
  ].filter(Boolean);

  const descrizione = parts.join(" · ");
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
    [impiantoId, fattura.data, descrizione]
  );

  revalidatePath(`/impianti/${impiantoId}`);
  return NextResponse.json({ ok: true, intervento: inserted.rows[0] });
}
