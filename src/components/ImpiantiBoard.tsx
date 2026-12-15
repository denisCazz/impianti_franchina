"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { AZIENDE } from "@/lib/aziende";
import { categoria, deadlines, formatDate, worstDeadline } from "@/lib/dates";
import { CATEGORIE, applyFiltri, byAzienda, homeHref, queryString, type Filtri } from "@/lib/filters";
import type { Impianto } from "@/lib/types";

type Row = Impianto & { documenti: number; foto: number };

const COLUMNS = "md:grid-cols-[4.5rem_1.4fr_7rem_1fr_1fr_1fr_5.5rem]";

function tone(state: string) {
  if (state === "late") return "bg-red-100 text-red-900";
  if (state === "soon") return "bg-amber-100 text-amber-950";
  if (state === "ok") return "bg-emerald-100 text-emerald-950";
  return "bg-[#f3efe6] text-[#6b645a]";
}

function labelFor(state: string, date: string | null, note: string | null) {
  if (state === "na") return note || "Non prevista";
  if (!date) return "—";
  return formatDate(date);
}

// Filters run in the browser on rows already loaded: a click updates the list at once
// and the URL is kept in sync with replaceState, without a round trip to the server.
export function ImpiantiExplorer({ rows, initial }: { rows: Row[]; initial: Filtri }) {
  const [filtri, setFiltri] = useState(initial);
  // A real navigation (e.g. the logo link back to "/") brings new filters from the server.
  useEffect(() => setFiltri(initial), [initial]);
  const deferredQ = useDeferredValue(filtri.q);
  const applied = useMemo(() => ({ ...filtri, q: deferredQ.trim() }), [filtri, deferredQ]);
  const visible = useMemo(() => applyFiltri(rows, applied), [rows, applied]);
  const statsRows = useMemo(() => byAzienda(rows, filtri.azienda), [rows, filtri.azienda]);

  useEffect(() => {
    const href = homeHref(applied);
    if (`${window.location.pathname}${window.location.search}` !== href) {
      window.history.replaceState(window.history.state, "", href);
    }
  }, [applied]);

  const update = (patch: Partial<Filtri>) => setFiltri((current) => ({ ...current, ...patch }));

  return (
    <>
      <FiltriBar rows={rows} filtri={filtri} onChange={update} />
      <div className="mt-5">
        <ImpiantiStats rows={statsRows} />
      </div>
      <div className="mt-4">
        <ImpiantiBoard rows={visible} filtri={applied} />
      </div>
    </>
  );
}

function FiltriBar({ rows, filtri, onChange }: { rows: Row[]; filtri: Filtri; onChange: (patch: Partial<Filtri>) => void }) {
  const aziende = AZIENDE.filter((name) => rows.some((row) => row.azienda === name));
  const counts = useMemo(() => {
    const map = new Map<string | null, number>([[null, rows.length]]);
    for (const row of rows) if (row.azienda) map.set(row.azienda, (map.get(row.azienda) || 0) + 1);
    return map;
  }, [rows]);

  return (
    <nav className="flex flex-col gap-3" aria-label="Filtri">
      <div className="flex flex-wrap gap-2">
        {[null, ...aziende].map((item) => {
          const active = filtri.azienda === item;
          return (
            <button
              type="button"
              key={item ?? "tutte"}
              onClick={() => onChange({ azienda: item })}
              aria-pressed={active}
              className={`shrink-0 rounded-xl px-3 py-2 text-sm font-medium ${
                active ? "bg-[#134828] text-white" : "border border-[#e4dccb] bg-[#fffdf8] text-[#3f3a33] hover:border-[#1d6b3a]"
              }`}
            >
              {item ?? "Tutte le aziende"}
              <span className={`tabular ml-2 text-xs ${active ? "text-emerald-100" : "text-[#8a8174]"}`}>
                {counts.get(item) ?? 0}
              </span>
            </button>
          );
        })}
      </div>
      <input
        type="search"
        value={filtri.q}
        onChange={(event) => onChange({ q: event.target.value })}
        placeholder="Cerca impianto, matricola, costruttore…"
        className="w-full rounded-xl border border-[#e4dccb] bg-white px-3 py-2.5 text-sm outline-none ring-[#1d6b3a] focus:ring-2 sm:max-w-sm"
      />
      <div className="flex flex-wrap gap-2">
        {[null, ...CATEGORIE].map((item) => {
          const active = filtri.categoria === item;
          return (
            <button
              type="button"
              key={item ?? "tutti"}
              onClick={() => onChange({ categoria: item })}
              aria-pressed={active}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm ${
                active ? "bg-[#1d6b3a] text-white" : "border border-[#e4dccb] bg-white text-[#3f3a33] hover:border-[#1d6b3a]"
              }`}
            >
              {item ?? "Tutti"}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function ImpiantiStats({ rows }: { rows: Row[] }) {
  const late = rows.filter((row) => deadlines(row).some((item) => item.state === "late")).length;
  const soon = rows.filter((row) => deadlines(row).some((item) => item.state === "soon")).length;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Stat label="In archivio" value={String(rows.length)} />
      <Stat label="Scadenze passate" value={String(late)} warn={late > 0} />
      <Stat label="Entro 45 giorni" value={String(soon)} />
    </div>
  );
}

function ImpiantiBoard({ rows, filtri }: { rows: Row[]; filtri: Filtri }) {
  const qs = queryString(filtri);
  const groups = new Map<string, { name: string; sezione: string; items: Row[] }>();
  for (const row of rows) {
    const name = row.azienda || "Senza azienda";
    const sezione = row.sezione || "";
    const key = `${name}\u0000${sezione}`;
    if (!groups.has(key)) groups.set(key, { name, sezione, items: [] });
    groups.get(key)!.items.push(row);
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[#e4dccb] bg-[#fffdf8]">
      <div className={`hidden gap-3 border-b border-[#efe7d8] px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#7a7368] md:grid ${COLUMNS}`}>
        <span>N°</span>
        <span>Impianto</span>
        <span>Matricola</span>
        <span>Manutenzione</span>
        <span>Verifica periodica</span>
        <span>Certificazioni</span>
        <span>File</span>
      </div>
      {[...groups.values()].map((group) => (
        <section key={`${group.name}-${group.sezione}`}>
          <h2 className="flex items-baseline gap-2 border-b border-[#efe7d8] bg-[#f6f1e6] px-4 py-2 text-sm font-semibold text-[#134828]">
            {group.name}
            {group.sezione && <span className="font-normal text-[#6b645a]">· {group.sezione}</span>}
            <span className="tabular ml-auto text-xs font-normal text-[#8a8174]">{group.items.length}</span>
          </h2>
          <ul>
            {group.items.map((row) => {
              const items = deadlines(row);
              const hot = worstDeadline(row);
              return (
                <li key={row.id} className="border-b border-[#f0e9dc] last:border-b-0">
                  <Link
                    href={qs ? `/impianti/${row.id}?${qs}` : `/impianti/${row.id}`}
                    className={`grid gap-2 px-4 py-3 hover:bg-[#fbf7ef] md:items-center md:gap-3 ${COLUMNS}`}
                  >
                    <span className="tabular text-sm text-[#6b645a]">{row.numero ?? "·"}</span>
                    <span>
                      <span className="block font-semibold">{row.nome}</span>
                      <span className="text-xs text-[#6b645a]">{row.tipo || categoria(row)}{row.ubicazione ? ` · ${row.ubicazione}` : ""}</span>
                    </span>
                    <span className="truncate text-sm font-semibold tracking-wide">{row.matricola || "—"}</span>
                    {items.map((item) => (
                      <span key={item.label} className={`w-fit rounded-full px-2 py-1 text-xs font-medium ${tone(item.state)}`}>
                        <span className="md:hidden">{item.label} </span>
                        {labelFor(item.state, item.date, item.note)}
                      </span>
                    ))}
                    <span className="text-sm text-[#5c564c]">
                      {row.documenti}
                      {row.foto > 0 && <span className="text-xs text-[#8a8174]"> · {row.foto} foto</span>}
                    </span>
                    {hot?.state === "late" && <span className="sr-only">scaduto</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {rows.length === 0 && <p className="px-4 py-8 text-sm text-[#6b645a]">Nessun impianto con questi filtri.</p>}
    </div>
  );
}

function Stat({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-2xl border border-[#e4dccb] bg-[#fffdf8] px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[#7a7368]">{label}</p>
      <p className={`tabular mt-1 text-3xl font-semibold ${warn ? "text-red-800" : "text-[#1c1915]"}`}>{value}</p>
    </div>
  );
}
