"use client";

import { Check, Cloud, Loader2, Pencil, Trash2, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { addInterventoAction, deleteInterventoAction, saveNoteAction, saveImpiantoAction } from "@/lib/actions";
import { SEZIONI } from "@/lib/aziende";
import { deadlines, formatDate } from "@/lib/dates";
import type { Modulo } from "@/lib/ruoli";
import type { Documento, Fattura, Intervento, Impianto } from "@/lib/types";
import { FattureSection } from "./FattureSection";

function tone(state: string) {
  if (state === "late") return "border-red-200 bg-red-50 text-red-950";
  if (state === "soon") return "border-amber-200 bg-amber-50 text-amber-950";
  if (state === "ok") return "border-emerald-200 bg-emerald-50 text-emerald-950";
  return "border-[#e4dccb] bg-[#fffdf8] text-[#3f3a33]";
}

function isImage(name: string) {
  return /\.(jpe?g|png|webp|gif)$/i.test(name);
}

function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ImpiantoDetail({
  impianto,
  interventi,
  documenti,
  fatture,
  r2Active,
  admin,
  vede,
}: {
  impianto: Impianto;
  interventi: Intervento[];
  documenti: Documento[];
  fatture: Fattura[];
  r2Active: boolean;
  admin: boolean;
  // Modules this person can see; the others arrive empty from the server.
  vede: Modulo[];
}) {
  const router = useRouter();
  const docInputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [fileQuery, setFileQuery] = useState("");
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [dragOverDoc, setDragOverDoc] = useState(false);
  const [docFeedback, setDocFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: number; value: string } | null>(null);
  const [savingName, setSavingName] = useState(false);

  const groups = new Map<string, Documento[]>();
  const q = fileQuery.trim().toLowerCase();
  const foto = documenti.filter((doc) => isImage(doc.nome));
  for (const doc of documenti) {
    if (isImage(doc.nome)) continue;
    if (q && !`${doc.nome} ${doc.cartella || ""}`.toLowerCase().includes(q)) continue;
    const key = doc.cartella || "Documenti";
    groups.set(key, [...(groups.get(key) || []), doc]);
  }

  async function handleDocumentUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setUploadingDoc(true);
    setDocFeedback(null);
    try {
      const body = new FormData();
      for (const file of Array.from(fileList)) {
        body.append("file", file);
      }
      const res = await fetch(`/api/impianti/${impianto.id}/documenti`, {
        method: "POST",
        body,
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; documenti?: Documento[] };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Errore durante il caricamento");
      }
      const count = json.documenti?.length || 1;
      setDocFeedback({
        type: "ok",
        text: count === 1 ? "File caricato e salvato al sicuro." : `${count} file caricati e salvati al sicuro.`,
      });
      router.refresh();
    } catch (error) {
      setDocFeedback({
        type: "err",
        text: error instanceof Error ? error.message : "Errore durante il caricamento",
      });
    } finally {
      setUploadingDoc(false);
      if (docInputRef.current) docInputRef.current.value = "";
    }
  }

  async function handleDeleteDoc(doc: Documento) {
    if (!window.confirm(`Eliminare "${doc.nome}"?`)) return;
    try {
      const res = await fetch(`/api/impianti/${impianto.id}/documenti/${doc.id}`, { method: "DELETE" });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || "Impossibile eliminare il file");
      router.refresh();
    } catch (error) {
      setDocFeedback({
        type: "err",
        text: error instanceof Error ? error.message : "Errore eliminazione file",
      });
    }
  }

  function startRename(doc: Documento) {
    setRenaming({ id: doc.id, value: doc.nome.replace(/\.[a-z0-9]{1,5}$/i, "") });
  }

  async function saveRename(doc: Documento) {
    if (!renaming || savingName) return;
    const nome = renaming.value.trim();
    if (!nome) return setRenaming(null);
    setSavingName(true);
    try {
      const res = await fetch(`/api/impianti/${impianto.id}/documenti/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || "Impossibile rinominare il file");
      setRenaming(null);
      router.refresh();
    } catch (error) {
      setDocFeedback({
        type: "err",
        text: error instanceof Error ? error.message : "Errore nella modifica del nome",
      });
    } finally {
      setSavingName(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#1d6b3a]">
            {[impianto.azienda, impianto.sezione, impianto.numero ? `Impianto ${impianto.numero}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">{impianto.nome}</h1>
          <p className="mt-1 text-sm text-[#5c564c]">
            {impianto.tipo || "Tipo non indicato"}
            {impianto.matricola ? ` · Matricola ${impianto.matricola}` : ""}
          </p>
        </div>
        {admin && (
          <button onClick={() => setEditing((value) => !value)} className="rounded-xl border border-[#e4dccb] bg-white px-3 py-2 text-sm font-medium">
            {editing ? "Chiudi modifica" : "Modifica scheda"}
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {deadlines(impianto).map((item) => (
          <div key={item.label} className={`rounded-2xl border px-4 py-3 ${tone(item.state)}`}>
            <p className="text-xs font-semibold uppercase tracking-wide opacity-70">{item.label}</p>
            <p className="tabular mt-1 text-lg font-semibold">
              {item.state === "na" ? item.note || "Non prevista" : formatDate(item.date)}
            </p>
          </div>
        ))}
      </div>

      {admin && editing ? (
        <form action={saveImpiantoAction} className="grid gap-3 rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={impianto.id} />
          <Field label="Nome" name="nome" defaultValue={impianto.nome} />
          <label className="text-sm font-medium">
            Categoria
            <select name="sezione" defaultValue={impianto.sezione || "Altro"} className="mt-1 w-full rounded-xl border border-[#e4dccb] bg-white px-3 py-2 text-sm">
              {SEZIONI.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
          <Field label="Tipo" name="tipo" defaultValue={impianto.tipo} />
          <Field label="Matricola" name="matricola" defaultValue={impianto.matricola} />
          <Field label="Costruttore" name="costruttore" defaultValue={impianto.costruttore} />
          <Field label="Modello" name="modello" defaultValue={impianto.modello} />
          <Field label="Data installazione" name="installazione" type="date" defaultValue={impianto.installazione} />
          <Field label="Potenza / capacità" name="potenza" defaultValue={impianto.potenza} />
          <Field label="Ubicazione" name="ubicazione" defaultValue={impianto.ubicazione} />
          <Field label="Proprietà / leasing" name="proprieta" defaultValue={impianto.proprieta} />
          <Field label="Ditta manutentrice" name="manutentore" defaultValue={impianto.manutentore} />
          <Field label="Contratto assistenza" name="contratto" defaultValue={impianto.contratto} />
          <Field label="Prossima manutenzione" name="manutenzione" type="date" defaultValue={impianto.manutenzione} />
          <Field label="Nota manutenzione" name="manutenzione_note" defaultValue={impianto.manutenzione_note} />
          <Field label="Prossima verifica periodica" name="verifica" type="date" defaultValue={impianto.verifica} />
          <Field label="Nota verifica" name="verifica_note" defaultValue={impianto.verifica_note} />
          <Field label="Scadenza certificazioni" name="certificazione" type="date" defaultValue={impianto.certificazione} />
          <Field label="Nota certificazioni" name="certificazione_note" defaultValue={impianto.certificazione_note} />
          <div className="sm:col-span-2">
            <button className="rounded-xl bg-[#1d6b3a] px-4 py-2.5 text-sm font-semibold text-white">Salva scheda</button>
          </div>
        </form>
      ) : (
        <dl className="grid gap-px overflow-hidden rounded-2xl border border-[#e4dccb] bg-[#e4dccb] sm:grid-cols-2">
          <Info label="Costruttore" value={impianto.costruttore} />
          <Info label="Modello" value={impianto.modello} />
          <Info label="Data installazione" value={formatDate(impianto.installazione)} />
          <Info label="Potenza / capacità" value={impianto.potenza} />
          <Info label="Ubicazione" value={impianto.ubicazione} />
          <Info label="Proprietà" value={impianto.proprieta} />
          <Info label="Ditta manutentrice" value={impianto.manutentore} />
          <Info label="Contratto assistenza" value={impianto.contratto} />
        </dl>
      )}

      {vede.includes("note") && (
        <section className="rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-4">
          <h2 className="text-lg font-semibold">Note</h2>
          <form action={saveNoteAction} className="mt-3">
            <input type="hidden" name="id" value={impianto.id} />
            <textarea
              name="note"
              defaultValue={impianto.note}
              rows={5}
              placeholder="Promemoria, accessi, cosa controllare alla prossima manutenzione…"
              className="w-full rounded-xl border border-[#e4dccb] bg-white px-3 py-2 text-sm outline-none ring-[#1d6b3a] focus:ring-2"
            />
            <button className="mt-3 rounded-xl bg-[#1c1915] px-4 py-2 text-sm font-semibold text-white">Salva nota</button>
          </form>
        </section>
      )}

      {vede.includes("interventi") && (
        <section className="rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-4">
          <h2 className="text-lg font-semibold">Interventi</h2>
          <form action={addInterventoAction} className="mt-3 grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
            <input type="hidden" name="id" value={impianto.id} />
            <input name="data" type="date" className="rounded-xl border border-[#e4dccb] bg-white px-3 py-2 text-sm" />
            <input name="descrizione" required placeholder="Descrizione dell’intervento" className="rounded-xl border border-[#e4dccb] bg-white px-3 py-2 text-sm" />
            <button className="rounded-xl bg-[#1d6b3a] px-4 py-2 text-sm font-semibold text-white">Aggiungi</button>
          </form>
          <ul className="mt-4 divide-y divide-[#f0e9dc]">
            {interventi.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 py-3">
                <div>
                  <p className="tabular text-xs font-semibold text-[#1d6b3a]">{formatDate(item.data)}</p>
                  <p className="text-sm">{item.descrizione}</p>
                  {item.autore && <p className="text-xs text-[#7a7368]">{item.autore}</p>}
                </div>
                {item.origine === "manuale" && (
                  <form action={deleteInterventoAction}>
                    <input type="hidden" name="id" value={item.id} />
                    <input type="hidden" name="impianto_id" value={impianto.id} />
                    <button className="text-xs text-[#8a8174]">Elimina</button>
                  </form>
                )}
              </li>
            ))}
            {interventi.length === 0 && <li className="py-3 text-sm text-[#6b645a]">Nessun intervento registrato.</li>}
          </ul>
        </section>
      )}

      {vede.includes("fatture") && <FattureSection impiantoId={impianto.id} initialFatture={fatture} r2Active={r2Active} admin={admin} />}

      {foto.length > 0 && (
        <section className="rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-4">
          <h2 className="text-lg font-semibold">
            Foto <span className="tabular text-sm font-normal text-[#7a7368]">{foto.length}</span>
          </h2>
          <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
            {foto.map((file) => (
              <li key={file.id} className="relative">
                <a href={`/api/files/${file.id}`} target="_blank" rel="noreferrer" className="group block">
                  <img
                    src={`/api/files/${file.id}`}
                    alt={file.nome}
                    loading="lazy"
                    className="aspect-[4/3] w-full rounded-xl border border-[#efe7d8] object-cover group-hover:border-[#1d6b3a]"
                  />
                </a>
                {renaming?.id === file.id ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void saveRename(file);
                    }}
                    className="mt-1.5 flex items-center gap-1"
                  >
                    <input
                      autoFocus
                      value={renaming.value}
                      onChange={(event) => setRenaming({ id: file.id, value: event.target.value })}
                      onKeyDown={(event) => event.key === "Escape" && setRenaming(null)}
                      aria-label="Nuovo nome della foto"
                      className="min-w-0 flex-1 rounded-md border border-[#d9d0bf] bg-white px-2 py-1 text-sm text-[#1c1915] outline-none focus:border-[#1d6b3a]"
                    />
                    <button type="submit" disabled={savingName} title="Salva nome" className="rounded-md p-0.5 text-[#1d6b3a] hover:bg-emerald-50 disabled:opacity-50">
                      {savingName ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    </button>
                    <button type="button" onClick={() => setRenaming(null)} title="Annulla" className="rounded-md p-0.5 text-[#7a7368] hover:bg-[#f3efe6]">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <div className="mt-1.5 flex items-start gap-1.5">
                    <p title={file.nome} className="line-clamp-2 min-w-0 flex-1 break-words text-sm font-medium leading-snug text-[#1c1915]">
                      {file.nome.replace(/\.[a-z0-9]{1,5}$/i, "")}
                    </p>
                    {admin && (
                      <button
                        type="button"
                        onClick={() => startRename(file)}
                        title="Rinomina foto"
                        aria-label={`Rinomina ${file.nome}`}
                        className="shrink-0 rounded-md border border-[#e4dccb] bg-white p-1 text-[#5c564c] hover:border-[#1d6b3a] hover:text-[#1d6b3a]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
                {admin && !file.percorso.startsWith("archivio/") && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteDoc(file)}
                    title="Elimina foto"
                    className="absolute right-2 top-2 rounded-lg bg-white/90 p-1 text-red-700 shadow-sm hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {vede.includes("documenti") && (
        <section className="rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold">Documenti</h2>
              {r2Active && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-900">
                  <Cloud className="h-3 w-3" /> R2
                </span>
              )}
            </div>
            <input
              value={fileQuery}
              onChange={(event) => setFileQuery(event.target.value)}
              placeholder="Cerca un file"
              className="rounded-xl border border-[#e4dccb] bg-white px-3 py-2 text-sm"
            />
          </div>

          {admin && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverDoc(true);
              }}
              onDragLeave={() => setDragOverDoc(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverDoc(false);
                void handleDocumentUpload(e.dataTransfer.files);
              }}
              className={`mt-3 flex flex-col items-center justify-between gap-3 rounded-2xl border-2 border-dashed p-4 transition sm:flex-row ${
                dragOverDoc ? "border-[#1d6b3a] bg-emerald-50/70" : "border-[#d8cebb] bg-[#fbf8f1]"
              }`}
            >
              <input
                ref={docInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => void handleDocumentUpload(e.target.files)}
              />
              <div className="text-center sm:text-left">
                <p className="text-sm font-semibold text-[#1c1915]">Carica libretti, polizze, foto o documenti</p>
                <p className="text-xs text-[#6b645a]">
                  Trascina uno o più file qui oppure clicca il tasto per scegliere (caricamento immediato).
                </p>
              </div>
              <button
                type="button"
                disabled={uploadingDoc}
                onClick={() => docInputRef.current?.click()}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#1c1915] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#332e27] disabled:opacity-60"
              >
                {uploadingDoc ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {uploadingDoc ? "Caricamento…" : "Carica file"}
              </button>
            </div>
          )}

          {docFeedback && (
            <p
              className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
                docFeedback.type === "err"
                  ? "border-red-200 bg-red-50 text-red-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-950"
              }`}
            >
              {docFeedback.text}
            </p>
          )}

          <div className="mt-4 space-y-5">
            {[...groups.entries()].map(([folder, files]) => (
              <div key={folder}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#7a7368]">{folder}</h3>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {files.map((file) => (
                    <li key={file.id} className="flex items-center gap-2 rounded-xl border border-[#efe7d8] bg-white pr-2 hover:border-[#1d6b3a]">
                      <a
                        href={`/api/files/${file.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2"
                      >
                        <span className="grid h-12 w-14 shrink-0 place-items-center rounded-lg bg-[#f3efe6] text-[10px] font-bold uppercase text-[#5c564c]">
                          {file.nome.split(".").pop()}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{file.nome}</span>
                          <span className="text-xs text-[#7a7368]">{sizeLabel(file.bytes)}</span>
                        </span>
                      </a>
                      {admin && !file.percorso.startsWith("archivio/") && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDoc(file)}
                          title="Elimina file"
                          className="shrink-0 rounded-lg p-1.5 text-[#8a8174] hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {groups.size === 0 && (
              <p className="text-sm text-[#6b645a]">{q ? "Nessun documento trovato." : "Nessun documento collegato."}</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  type?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue || ""}
        className="mt-1 w-full rounded-xl border border-[#e4dccb] bg-white px-3 py-2 outline-none ring-[#1d6b3a] focus:ring-2"
      />
    </label>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="bg-[#fffdf8] px-4 py-3">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#7a7368]">{label}</dt>
      <dd className="mt-1 text-sm">{value && value !== "—" ? value : "—"}</dd>
    </div>
  );
}
