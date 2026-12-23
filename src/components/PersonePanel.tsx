"use client";

import { Pencil, Plus, Trash2, Unlink } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { AZIENDE } from "@/lib/aziende";
import { eliminaPersonaAction, salvaPersonaAction, scollegaPersonaAction, type Persona } from "@/lib/persone";
import { RUOLI, type Ruolo } from "@/lib/ruoli";

const input = "mt-1 w-full rounded-xl border border-[#e4dccb] bg-white px-3 py-2 outline-none ring-[#1d6b3a] focus:ring-2";

export function PersonePanel({ persone, mioId }: { persone: Persona[]; mioId: number }) {
  // null = closed, 0 = new person, otherwise the id being edited.
  const [aperta, setAperta] = useState<number | null>(null);
  const [avviso, setAvviso] = useState<string | null>(null);

  const fatto = (messaggio: string) => {
    setAvviso(messaggio);
    setAperta(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm font-medium text-[#1d6b3a]">{avviso}</p>
        <button
          type="button"
          onClick={() => {
            setAvviso(null);
            setAperta(aperta === 0 ? null : 0);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d6b3a] px-3 py-2 text-sm font-semibold text-white"
        >
          <Plus className="h-4 w-4" aria-hidden /> Nuova persona
        </button>
      </div>

      {aperta === 0 && <PersonaForm onDone={fatto} onCancel={() => setAperta(null)} />}

      <ul className="space-y-3">
        {persone.map((persona) =>
          aperta === persona.id ? (
            <li key={persona.id}>
              <PersonaForm persona={persona} onDone={fatto} onCancel={() => setAperta(null)} />
            </li>
          ) : (
            <li key={persona.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-4">
              <div className="min-w-0">
                <p className="font-semibold">
                  {persona.nome}
                  <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${persona.ruolo === "admin" ? "bg-amber-100 text-amber-950" : "bg-emerald-100 text-emerald-950"}`}>
                    {persona.ruolo === "admin" ? "Admin" : "Operatore"}
                  </span>
                  {!persona.attivo && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-900">Sospeso</span>}
                </p>
                <p className="break-all text-sm text-[#5c564c]">{persona.email}</p>
                <p className="mt-1 text-xs text-[#6b645a]">
                  {persona.ruolo === "admin" ? "Tutte le società" : persona.aziende.join(" · ") || "Nessuna società abilitata"}
                </p>
              </div>
              {persona.principale ? (
                <span className="text-xs text-[#6b645a]">Amministratore principale</span>
              ) : persona.collegata ? (
                <form
                  action={scollegaPersonaAction}
                  onSubmit={(event) => {
                    if (!window.confirm(`Scollegare ${persona.nome} da Accessi? Si gestirà di nuovo da qui, con la password di questa app.`)) event.preventDefault();
                  }}
                  className="flex items-center gap-3"
                >
                  <input type="hidden" name="id" value={persona.id} />
                  <span className="text-xs text-[#6b645a]">Si gestisce da Accessi</span>
                  <button className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dccb] bg-white px-3 py-2 text-sm">
                    <Unlink className="h-4 w-4" aria-hidden /> Scollega
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAvviso(null);
                      setAperta(persona.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dccb] bg-white px-3 py-2 text-sm"
                  >
                    <Pencil className="h-4 w-4" aria-hidden /> Modifica
                  </button>
                  {persona.id !== mioId && (
                    <form
                      action={eliminaPersonaAction}
                      onSubmit={(event) => {
                        if (!window.confirm(`Eliminare l'accesso di ${persona.nome}?`)) event.preventDefault();
                      }}
                    >
                      <input type="hidden" name="id" value={persona.id} />
                      <button title="Elimina" aria-label={`Elimina ${persona.nome}`} className="rounded-xl p-2 text-[#8a8174] hover:bg-red-50 hover:text-red-700">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </form>
                  )}
                </div>
              )}
            </li>
          )
        )}
      </ul>
    </div>
  );
}

function PersonaForm({ persona, onDone, onCancel }: { persona?: Persona; onDone: (messaggio: string) => void; onCancel: () => void }) {
  const [state, action, pending] = useActionState(salvaPersonaAction, null);
  // Controlled fields: React resets uncontrolled ones after every submit, even a rejected one.
  const [nome, setNome] = useState(persona?.nome ?? "");
  const [email, setEmail] = useState(persona?.email ?? "");
  const [password, setPassword] = useState("");
  const [ruolo, setRuolo] = useState<Ruolo>(persona?.ruolo ?? "operatore");
  const [aziende, setAziende] = useState<string[]>(persona?.aziende ?? []);
  const [attivo, setAttivo] = useState(persona?.attivo ?? true);

  useEffect(() => {
    if (state?.ok) onDone(state.messaggio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form action={action} className="grid gap-3 rounded-2xl border border-[#1d6b3a]/40 bg-[#fbf8f1] p-4 sm:grid-cols-2">
      {persona && <input type="hidden" name="id" value={persona.id} />}
      <label className="block text-sm">
        <span className="font-medium">Nome e cognome</span>
        <input name="nome" required value={nome} onChange={(event) => setNome(event.target.value)} className={input} />
      </label>
      <label className="block text-sm">
        <span className="font-medium">Email di accesso</span>
        <input name="email" type="email" required autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} className={input} />
      </label>
      <label className="block text-sm">
        <span className="font-medium">{persona ? "Nuova password (vuota = resta quella attuale)" : "Password (almeno 8 caratteri)"}</span>
        <input name="password" type="text" autoComplete="off" required={!persona} minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} className={input} />
      </label>
      <label className="block text-sm">
        <span className="font-medium">Ruolo</span>
        <select name="ruolo" value={ruolo} onChange={(event) => setRuolo(event.target.value as Ruolo)} className={input}>
          {RUOLI.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-[#6b645a]">{RUOLI.find((item) => item.value === ruolo)?.descrizione}</span>
      </label>
      {ruolo === "operatore" && (
        <fieldset className="text-sm sm:col-span-2">
          <legend className="font-medium">Società che può vedere</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {AZIENDE.map((name) => (
              <label key={name} className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#e4dccb] bg-white px-3 py-2">
                <input
                  type="checkbox"
                  name="aziende"
                  value={name}
                  checked={aziende.includes(name)}
                  onChange={(event) => setAziende((current) => (event.target.checked ? [...current, name] : current.filter((item) => item !== name)))}
                  className="accent-[#1d6b3a]"
                />
                <span>{name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="inline-flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="attivo" value="1" checked={attivo} onChange={(event) => setAttivo(event.target.checked)} className="accent-[#1d6b3a]" />
        <span>Accesso attivo</span>
      </label>
      {state && !state.ok && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 sm:col-span-2">{state.messaggio}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button disabled={pending} className="rounded-xl bg-[#1d6b3a] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
          {pending ? "Salvo…" : "Salva"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-xl border border-[#e4dccb] bg-white px-4 py-2.5 text-sm">Annulla</button>
      </div>
    </form>
  );
}
