"use client";

import {
  Check,
  Cloud,
  ExternalLink,
  FilePlus2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatDate } from "@/lib/dates";
import type { Fattura } from "@/lib/types";

function euro(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(value);
}

function statoBadge(stato: Fattura["stato_estrazione"]) {
  if (stato === "xml") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
        <Check className="h-3 w-3" /> XML automatico
      </span>
    );
  }
  if (stato === "ai") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
        <Sparkles className="h-3 w-3" /> Estratta con AI
      </span>
    );
  }
  if (stato === "errore") {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
        Da verificare
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-[#efe7d8] px-2 py-0.5 text-[11px] font-semibold text-[#5c564c]">
      Inserimento manuale
    </span>
  );
}

type EditableRow = {
  attivita: string;
  quantita: string;
  costo: string;
  iva_percent: string;
};

export function FattureSection({
  impiantoId,
  initialFatture,
  r2Active,
  admin,
}: {
  impiantoId: number;
  initialFatture: Fattura[];
  r2Active: boolean;
  admin: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fatture, setFatture] = useState<Fattura[]>(initialFatture);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "info" | "err"; text: string } | null>(null);

  useEffect(() => {
    setFatture(initialFatture);
  }, [initialFatture]);

  const totaleComplessivo = fatture.reduce((sum, f) => {
    const fallbackSum = f.voci.reduce((s, v) => s + v.costo, 0);
    return sum + (f.totale ?? fallbackSum);
  }, 0);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setFeedback(null);

    try {
      const added: Fattura[] = [];
      let lastInfo: string | null = null;

      for (const file of Array.from(fileList)) {
        const body = new FormData();
        body.append("file", file);
        const res = await fetch(`/api/impianti/${impiantoId}/fatture`, {
          method: "POST",
          body,
        });
        const json = (await res.json()) as {
          ok?: boolean;
          error?: string;
          fattura?: Fattura;
          extractionMessage?: string | null;
        };
        if (!res.ok || !json.ok || !json.fattura) {
          throw new Error(json.error || `Errore caricamento ${file.name}`);
        }
        added.push(json.fattura);
        if (json.extractionMessage) lastInfo = json.extractionMessage;
      }

      setFatture((prev) => [...added.reverse(), ...prev]);
      if (lastInfo) {
        setFeedback({ type: "info", text: lastInfo });
      } else {
        setFeedback({
          type: "ok",
          text:
            added.length === 1
              ? "Fattura salvata ed estrazione completata."
              : `${added.length} fatture salvate ed elaborate.`,
        });
      }
      router.refresh();
    } catch (error) {
      setFeedback({
        type: "err",
        text: error instanceof Error ? error.message : "Errore durante il caricamento della fattura.",
      });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section className="rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-semibold">
            Fatture <span className="tabular text-sm font-normal text-[#7a7368]">{fatture.length}</span>
          </h2>
          {fatture.length > 0 && (
            <span className="tabular rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#134828] border border-emerald-200">
              Totale: {euro(totaleComplessivo)}
            </span>
          )}
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
            r2Active
              ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
              : "bg-[#f3efe6] text-[#6b645a] border border-[#e4dccb]"
          }`}
        >
          <Cloud className="h-3.5 w-3.5" />
          {r2Active ? "Salvataggio sicuro Cloudflare R2" : "Archivio locale"}
        </span>
      </div>

      {admin && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={`mt-3 flex flex-col items-center justify-between gap-3 rounded-2xl border-2 border-dashed p-4 transition sm:flex-row ${
            dragOver ? "border-[#1d6b3a] bg-emerald-50/70" : "border-[#d8cebb] bg-[#fbf8f1]"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.xml,.p7m,image/*"
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <div className="text-center sm:text-left">
            <p className="text-sm font-semibold text-[#1c1915]">Carica una fattura (PDF, foto, XML o .p7m)</p>
            <p className="text-xs text-[#6b645a]">
              Trascina qui il file oppure usa il tasto: estrae attività e costi nella tabellina e salva su cloud.
            </p>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#1d6b3a] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#134828] disabled:opacity-60"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePlus2 className="h-4 w-4" />}
            {uploading ? "Salvataggio ed estrazione…" : "Carica fattura"}
          </button>
        </div>
      )}

      {feedback && (
        <p
          className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
            feedback.type === "err"
              ? "border-red-200 bg-red-50 text-red-900"
              : feedback.type === "info"
                ? "border-amber-200 bg-amber-50 text-amber-950"
                : "border-emerald-200 bg-emerald-50 text-emerald-950"
          }`}
        >
          {feedback.text}
        </p>
      )}

      <div className="mt-4 space-y-4">
        {fatture.map((fattura) => (
          <FatturaCard
            key={fattura.id}
            fattura={fattura}
            admin={admin}
            onUpdated={(updated) => {
              setFatture((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
              router.refresh();
            }}
            onDeleted={(deletedId) => {
              setFatture((prev) => prev.filter((f) => f.id !== deletedId));
              router.refresh();
            }}
            onCopiedToIntervento={() => {
              setFeedback({ type: "ok", text: "Attività della fattura riportata nello storico interventi." });
              router.refresh();
            }}
          />
        ))}
        {fatture.length === 0 && (
          <p className="text-sm text-[#6b645a]">Nessuna fattura caricata per questo impianto.</p>
        )}
      </div>
    </section>
  );
}

function FatturaCard({
  fattura,
  admin,
  onUpdated,
  onDeleted,
  onCopiedToIntervento,
}: {
  fattura: Fattura;
  admin: boolean;
  onUpdated: (updated: Fattura) => void;
  onDeleted: (id: number) => void;
  onCopiedToIntervento: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [fornitore, setFornitore] = useState(fattura.fornitore || "");
  const [numero, setNumero] = useState(fattura.numero || "");
  const [data, setData] = useState(fattura.data || "");
  const [imponibile, setImponibile] = useState(fattura.imponibile !== null ? String(fattura.imponibile) : "");
  const [iva, setIva] = useState(fattura.iva !== null ? String(fattura.iva) : "");
  const [totale, setTotale] = useState(fattura.totale !== null ? String(fattura.totale) : "");
  const [rows, setRows] = useState<EditableRow[]>(() =>
    fattura.voci.length > 0
      ? fattura.voci.map((v) => ({
          attivita: v.attivita,
          quantita: v.quantita !== null ? String(v.quantita) : "",
          costo: String(v.costo),
          iva_percent: v.iva_percent !== null ? String(v.iva_percent) : "",
        }))
      : [{ attivita: "", quantita: "1", costo: "", iva_percent: "22" }]
  );

  function startEdit() {
    setFornitore(fattura.fornitore || "");
    setNumero(fattura.numero || "");
    setData(fattura.data || "");
    setImponibile(fattura.imponibile !== null ? String(fattura.imponibile) : "");
    setIva(fattura.iva !== null ? String(fattura.iva) : "");
    setTotale(fattura.totale !== null ? String(fattura.totale) : "");
    setRows(
      fattura.voci.length > 0
        ? fattura.voci.map((v) => ({
            attivita: v.attivita,
            quantita: v.quantita !== null ? String(v.quantita) : "",
            costo: String(v.costo),
            iva_percent: v.iva_percent !== null ? String(v.iva_percent) : "",
          }))
        : [{ attivita: "", quantita: "1", costo: "", iva_percent: "22" }]
    );
    setEditing(true);
    setError(null);
  }

  async function saveEdit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/fatture/${fattura.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fornitore,
          numero,
          data,
          imponibile,
          iva,
          totale,
          note: fattura.note,
          voci: rows
            .filter((r) => r.attivita.trim().length > 0)
            .map((r) => ({
              attivita: r.attivita.trim(),
              quantita: r.quantita === "" ? null : Number(r.quantita.replace(",", ".")),
              costo: r.costo === "" ? 0 : Number(r.costo.replace(",", ".")),
              iva_percent: r.iva_percent === "" ? null : Number(r.iva_percent.replace(",", ".")),
            })),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; fattura?: Fattura };
      if (!res.ok || !json.ok || !json.fattura) {
        throw new Error(json.error || "Salvataggio non riuscito");
      }
      setEditing(false);
      onUpdated(json.fattura);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore durante il salvataggio");
    } finally {
      setBusy(false);
    }
  }

  async function reanalyze() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/fatture/${fattura.id}/reanalyze`, { method: "POST" });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        fattura?: Fattura;
        extractionMessage?: string | null;
      };
      if (!res.ok || !json.ok || !json.fattura) {
        throw new Error(json.error || "Rianalisi non riuscita");
      }
      if (json.extractionMessage) setError(json.extractionMessage);
      onUpdated(json.fattura);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore rianalisi");
    } finally {
      setBusy(false);
    }
  }

  async function copyToIntervento() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/fatture/${fattura.id}/to-intervento`, { method: "POST" });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || "Errore copia negli interventi");
      onCopiedToIntervento();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm("Eliminare questa fattura e il file collegato?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/fatture/${fattura.id}`, { method: "DELETE" });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || "Errore eliminazione");
      onDeleted(fattura.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore eliminazione");
      setBusy(false);
    }
  }

  const sumVoci = fattura.voci.reduce((acc, v) => acc + v.costo, 0);
  const displayTotal = fattura.totale ?? (fattura.voci.length > 0 ? sumVoci : null);

  return (
    <div className="overflow-hidden rounded-2xl border border-[#e4dccb] bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#f0e9dc] bg-[#faf6ed] px-4 py-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#1c1915]">
              {fattura.fornitore || fattura.documento_nome || "Fattura"}
            </h3>
            {statoBadge(fattura.stato_estrazione)}
          </div>
          <p className="mt-1 text-xs text-[#6b645a]">
            {[
              fattura.numero ? `N° ${fattura.numero}` : null,
              fattura.data ? formatDate(fattura.data) : null,
              fattura.documento_nome,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular text-base font-bold text-[#134828]">{euro(displayTotal)}</span>
          {fattura.documento_id && (
            <a
              href={`/api/files/${fattura.documento_id}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-[#e4dccb] bg-white px-2.5 py-1.5 text-xs font-medium text-[#3f3a33] hover:border-[#1d6b3a]"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Apri file
            </a>
          )}
          {admin && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => (editing ? setEditing(false) : startEdit())}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e4dccb] bg-white px-2.5 py-1.5 text-xs font-medium text-[#3f3a33] hover:border-[#1d6b3a]"
              >
                <Pencil className="h-3.5 w-3.5" /> {editing ? "Annulla" : "Modifica tabella"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void copyToIntervento()}
                title="Copia attività e costo nello storico interventi"
                className="inline-flex items-center gap-1 rounded-lg border border-[#e4dccb] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d6b3a] hover:border-[#1d6b3a]"
              >
                <Wrench className="h-3.5 w-3.5" /> Segna in interventi
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void reanalyze()}
                title="Rianalizza il file fattura"
                className="inline-flex items-center gap-1 rounded-lg border border-[#e4dccb] bg-white px-2 py-1.5 text-xs text-[#6b645a] hover:border-[#1d6b3a]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDelete()}
                title="Elimina fattura"
                className="inline-flex items-center gap-1 rounded-lg border border-[#e4dccb] bg-white px-2 py-1.5 text-xs text-red-700 hover:border-red-300 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {error && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">{error}</p>}

      {editing ? (
        <div className="space-y-4 p-4">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs font-medium">
              Fornitore
              <input
                value={fornitore}
                onChange={(e) => setFornitore(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#e4dccb] px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-medium">
              Numero fattura
              <input
                value={numero}
                onChange={(e) => setNumero(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#e4dccb] px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-medium">
              Data
              <input
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#e4dccb] px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#efe7d8]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f6f1e6] text-[11px] font-semibold uppercase tracking-wide text-[#7a7368]">
                <tr>
                  <th className="px-3 py-2">Attività / Ricambio</th>
                  <th className="w-20 px-2 py-2">Q.tà</th>
                  <th className="w-28 px-2 py-2">Costo €</th>
                  <th className="w-20 px-2 py-2">IVA %</th>
                  <th className="w-10 px-2 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0e9dc]">
                {rows.map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-2 py-1.5">
                      <input
                        value={row.attivita}
                        onChange={(e) =>
                          setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, attivita: e.target.value } : r)))
                        }
                        placeholder="Es. Tagliando, cambio olio e filtri"
                        className="w-full rounded-lg border border-[#e4dccb] px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={row.quantita}
                        onChange={(e) =>
                          setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, quantita: e.target.value } : r)))
                        }
                        className="tabular w-full rounded-lg border border-[#e4dccb] px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={row.costo}
                        onChange={(e) =>
                          setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, costo: e.target.value } : r)))
                        }
                        placeholder="0.00"
                        className="tabular w-full rounded-lg border border-[#e4dccb] px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={row.iva_percent}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, iva_percent: e.target.value } : r))
                          )
                        }
                        placeholder="22"
                        className="tabular w-full rounded-lg border border-[#e4dccb] px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-xs text-red-700 hover:underline"
                        title="Rimuovi riga"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <button
              type="button"
              onClick={() =>
                setRows((prev) => [...prev, { attivita: "", quantita: "1", costo: "", iva_percent: "22" }])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[#e4dccb] bg-white px-3 py-1.5 text-xs font-medium hover:border-[#1d6b3a]"
            >
              <Plus className="h-3.5 w-3.5" /> Aggiungi riga
            </button>

            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-medium">
                Imponibile €
                <input
                  value={imponibile}
                  onChange={(e) => setImponibile(e.target.value)}
                  className="tabular mt-1 block w-28 rounded-lg border border-[#e4dccb] px-2 py-1 text-sm"
                />
              </label>
              <label className="text-xs font-medium">
                IVA €
                <input
                  value={iva}
                  onChange={(e) => setIva(e.target.value)}
                  className="tabular mt-1 block w-24 rounded-lg border border-[#e4dccb] px-2 py-1 text-sm"
                />
              </label>
              <label className="text-xs font-medium">
                Totale €
                <input
                  value={totale}
                  onChange={(e) => setTotale(e.target.value)}
                  className="tabular mt-1 block w-28 rounded-lg border border-[#e4dccb] px-2 py-1 text-sm font-semibold"
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void saveEdit()}
                className="rounded-xl bg-[#1d6b3a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#134828] disabled:opacity-60"
              >
                {busy ? "Salvataggio…" : "Salva tabellina"}
              </button>
            </div>
          </div>
        </div>
      ) : fattura.voci.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#f0e9dc] text-[11px] font-semibold uppercase tracking-wide text-[#7a7368]">
              <tr>
                <th className="px-4 py-2">Attività / Voce</th>
                <th className="w-20 px-3 py-2 text-right">Q.tà</th>
                <th className="w-28 px-3 py-2 text-right">Costo</th>
                <th className="w-20 px-4 py-2 text-right">IVA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f5efe3]">
              {fattura.voci.map((voce) => (
                <tr key={voce.id} className="hover:bg-[#fcfaf5]">
                  <td className="px-4 py-2 text-[#1c1915]">{voce.attivita}</td>
                  <td className="tabular px-3 py-2 text-right text-[#6b645a]">
                    {voce.quantita !== null ? voce.quantita : "—"}
                  </td>
                  <td className="tabular px-3 py-2 text-right font-medium text-[#1c1915]">{euro(voce.costo)}</td>
                  <td className="tabular px-4 py-2 text-right text-xs text-[#7a7368]">
                    {voce.iva_percent !== null ? `${voce.iva_percent}%` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-[#efe7d8] bg-[#faf6ed] text-xs font-medium text-[#5c564c]">
              <tr>
                <td colSpan={2} className="px-4 py-2 text-right">
                  {fattura.imponibile !== null && `Imponibile ${euro(fattura.imponibile)}`}
                  {fattura.imponibile !== null && fattura.iva !== null && " · "}
                  {fattura.iva !== null && `IVA ${euro(fattura.iva)}`}
                </td>
                <td className="tabular px-3 py-2 text-right text-sm font-bold text-[#134828]">
                  {euro(displayTotal)}
                </td>
                <td className="px-4 py-2"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-[#6b645a]">
          <span>
            {fattura.note || `Nessuna riga estratta automaticamente.${admin ? " Clicca su «Modifica tabella» per inserire attività e costi." : ""}`}
          </span>
          {admin && (
            <button
              type="button"
              onClick={startEdit}
              className="font-semibold text-[#1d6b3a] hover:underline"
            >
              + Compila tabellina
            </button>
          )}
        </div>
      )}
    </div>
  );
}
