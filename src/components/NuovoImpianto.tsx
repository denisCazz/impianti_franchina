"use client";

import { Plus, X } from "lucide-react";
import { useActionState, useRef } from "react";
import { createImpiantoAction } from "@/lib/actions";
import { AZIENDE, SEZIONI } from "@/lib/aziende";

const field = "mt-1 w-full rounded-lg border border-[#d9d0bf] bg-white px-3 py-2 text-sm outline-none focus:border-[#1d6b3a]";
const label = "block text-xs font-semibold uppercase tracking-wide text-[#7a7368]";

export function NuovoImpianto() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(createImpiantoAction, null);

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[#134828] px-3 py-2 text-sm font-semibold text-white hover:bg-[#1d6b3a]"
      >
        <Plus className="h-4 w-4" /> Nuovo impianto
      </button>
      <dialog
        ref={dialog}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-0 backdrop:bg-black/40"
      >
        <form action={action} className="space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Nuovo impianto</h2>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Chiudi" className="rounded-lg p-1 hover:bg-[#f3efe6]">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className={label}>Azienda</span>
              <select name="azienda" required defaultValue="" className={field}>
                <option value="" disabled>Seleziona l&apos;azienda…</option>
                {AZIENDE.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className={label}>Categoria</span>
              <select name="sezione" required defaultValue={SEZIONI[0]} className={field}>
                {SEZIONI.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className={label}>Nome</span>
              <input name="nome" required placeholder="Es. Cogeneratore 1" className={field} />
            </label>
            <label>
              <span className={label}>Tipo</span>
              <input name="tipo" placeholder="Es. Motore cogenerativo" className={field} />
            </label>
            <label>
              <span className={label}>Matricola</span>
              <input name="matricola" placeholder="Facoltativa" className={field} />
            </label>
          </div>
          {state?.error && <p className="rounded-lg bg-red-100 px-3 py-2 text-sm text-red-900">{state.error}</p>}
          <p className="text-xs text-[#6b645a]">Dopo il salvataggio si apre la scheda per completare scadenze e dettagli.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className="rounded-lg border border-[#d9d0bf] px-3 py-2 text-sm hover:bg-[#f3efe6]">
              Annulla
            </button>
            <button disabled={pending} className="rounded-lg bg-[#134828] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d6b3a] disabled:opacity-60">
              {pending ? "Salvataggio…" : "Crea impianto"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
