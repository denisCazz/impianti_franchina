import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { AZIENDE, SEZIONI } from "@/lib/aziende";
import { ensureReady } from "@/lib/bootstrap";
import { query } from "@/lib/db";
import { dataIso, integrazioneError, testo } from "@/lib/integrazione";

export const dynamic = "force-dynamic";

type Creato = { id: number; codice: string; nome: string };

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const esito = (rows: Creato[], esistente: boolean) =>
  NextResponse.json({
    esistente,
    creati: rows.map((row) => ({ id: row.id, nome: row.nome, path: `/impianti/${row.id}` })),
  });

// Turns a completed purchase quote into plants. Codes derive from the quote id, so
// sending the same quote twice returns the plants already created.
export async function POST(request: NextRequest) {
  const denied = integrazioneError(request);
  if (denied) return fail(denied.error, denied.status);

  const body = await request.json().catch(() => null);
  const preventivo = testo(body?.preventivo, 12);
  if (!preventivo || !/^[a-f0-9]{12}$/.test(preventivo)) return fail("Preventivo non valido");
  const elementi: unknown = body.elementi;
  if (!Array.isArray(elementi) || !elementi.length || elementi.length > 50) return fail("Nessun impianto da creare");

  await ensureReady();
  const prefix = `PREV-${preventivo}-`;
  const existing = () =>
    query<Creato>(`SELECT id, codice, nome FROM impianti WHERE starts_with(codice, $1) ORDER BY id`, [prefix]);
  const before = await existing();
  if (before.rows.length) return esito(before.rows, true);

  const note = testo(body.note, 4000) ?? "";
  const righe = [];
  const matricole = new Set<string>();
  for (const [index, item] of elementi.entries()) {
    const at = elementi.length > 1 ? `Impianto ${index + 1}: ` : "";
    const nome = testo(item?.nome, 200);
    const azienda = testo(item?.azienda);
    const sezione = testo(item?.sezione);
    const matricola = testo(item?.matricola, 100);
    if (!nome) return fail(`${at}inserisci il nome`);
    if (!azienda || !AZIENDE.includes(azienda)) return fail(`${at}azienda non valida`);
    if (!sezione || !SEZIONI.includes(sezione)) return fail(`${at}categoria non valida`);
    if (matricola) {
      if (matricole.has(matricola.toUpperCase())) return fail(`Matricola ${matricola} ripetuta`);
      matricole.add(matricola.toUpperCase());
    }
    righe.push({
      ord: index + 1,
      codice: `${prefix}${index + 1}`,
      nome,
      azienda,
      sezione,
      matricola,
      tipo: testo(item.tipo, 200),
      costruttore: testo(item.costruttore, 200),
      modello: testo(item.modello, 200),
      potenza: testo(item.potenza, 100),
      ubicazione: testo(item.ubicazione, 300),
      installazione: dataIso(item.installazione),
      note,
    });
  }
  if (matricole.size) {
    const dup = await query<{ matricola: string }>(
      `SELECT matricola FROM impianti WHERE upper(matricola) = ANY($1::text[]) LIMIT 1`,
      [[...matricole]]
    );
    if (dup.rows[0]) return fail(`Esiste già un impianto con matricola ${dup.rows[0].matricola}`, 409);
  }

  // One statement: either every plant of the quote is created or none is.
  const created = await query<Creato>(
    `INSERT INTO impianti (numero, nome, tipo, matricola, codice, costruttore, modello, potenza, ubicazione, installazione, note, gruppo, azienda, sezione)
     SELECT
       (SELECT coalesce(max(i.numero), 0) FROM impianti i WHERE i.azienda = r.azienda AND i.sezione = r.sezione)
         + row_number() OVER (PARTITION BY r.azienda, r.sezione ORDER BY r.ord),
       r.nome, r.tipo, r.matricola, r.codice, r.costruttore, r.modello, r.potenza, r.ubicazione, r.installazione, r.note, 'impianto', r.azienda, r.sezione
     FROM jsonb_to_recordset($1::jsonb) AS r(
       ord int, codice text, nome text, azienda text, sezione text, matricola text, tipo text, costruttore text,
       modello text, potenza text, ubicazione text, installazione date, note text
     )
     ORDER BY r.ord
     ON CONFLICT (codice) DO NOTHING
     RETURNING id, codice, nome`,
    [JSON.stringify(righe)]
  );
  revalidatePath("/");
  if (created.rows.length < righe.length) return esito((await existing()).rows, true);
  return esito(created.rows, false);
}
