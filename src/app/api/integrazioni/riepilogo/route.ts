import { NextResponse, type NextRequest } from "next/server";
import { deadlines } from "@/lib/dates";
import { listImpianti } from "@/lib/impianti";
import { integrazioneError } from "@/lib/integrazione";

export const dynamic = "force-dynamic";

const GIORNI = 90;

// Numbers and things to do for the dashboard of sito-franchina (admin only there). Same shape in every app.
export async function GET(request: NextRequest) {
  const denied = integrazioneError(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  try {
    const active = (await listImpianti(null)).filter((i) => i.gruppo !== "archivio");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
    const days = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000);
    const items = active
      .flatMap((impianto) => deadlines(impianto).map((d) => ({ impianto, d, date: d.date?.slice(0, 10) ?? "" })))
      .filter((x) => x.date && x.d.state !== "na" && days(x.date) <= GIORNI)
      .sort((a, b) => a.date.localeCompare(b.date));
    return NextResponse.json(
      {
        numeri: [
          { etichetta: "impianti", valore: active.length },
          { etichetta: "scadenze entro 45 giorni", valore: items.filter((x) => x.d.state === "soon").length },
        ],
        nota: null,
        avvisi: items.map(({ impianto, d, date }) => ({
          id: `${d.label}-${impianto.id}`,
          titolo: `${d.label}: ${impianto.nome.replace(/\s+/g, " ").trim()}`,
          dettaglio: [impianto.ubicazione, impianto.azienda].filter(Boolean).join(", "),
          data: date,
          vai: `/impianti/${impianto.id}`,
          giorni: days(date),
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Riepilogo per il sito:", error);
    return NextResponse.json({ error: "Riepilogo non riuscito" }, { status: 500 });
  }
}
