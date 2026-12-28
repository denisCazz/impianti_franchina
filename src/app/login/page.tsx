"use client";

import { useActionState } from "react";
import { loginAction } from "@/lib/actions";

type Stato = { error?: string; codice?: boolean; dati: FormData } | null;

// The phone code comes after the password: the first form stays here in memory and goes back with it.
async function entra(prima: Stato, modulo: FormData): Promise<Stato> {
  if (prima?.codice) modulo.forEach((valore, nome) => prima.dati.set(nome, valore));
  const dati = prima?.codice ? prima.dati : modulo;
  return { ...(await loginAction(dati)), dati };
}

export default function LoginPage() {
  const [state, action, pending] = useActionState(entra, null);

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10">
      <form action={action} className="w-full max-w-md rounded-3xl border border-[#e4dccb] bg-[#fffdf8] p-8 shadow-[0_20px_60px_-30px_rgba(28,25,21,0.45)]">
        <div className="flex items-center gap-4">
          <img src="/logo-franchina.png" alt="Franchina" className="h-16 w-16 rounded-2xl bg-white object-contain" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#1d6b3a]">Impianti aziendali Franchina</p>
            <h1 className="text-2xl font-semibold tracking-tight">Registro impianti</h1>
          </div>
        </div>
        <p className="mt-5 text-sm leading-6 text-[#5c564c]">
          Manutenzioni, verifiche, note e documenti di ogni impianto. Accesso riservato all’azienda.
        </p>
        {state?.error && (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>
        )}
        {state?.codice ? (
          <label className="mt-6 block text-sm font-medium">
            Codice a 6 cifre dal telefono
            <input
              name="codice"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              autoFocus
              required
              className="mt-1 w-full rounded-xl border border-[#e4dccb] bg-white px-3 py-2.5 outline-none ring-[#1d6b3a] focus:ring-2"
            />
          </label>
        ) : (
          <>
            <label className="mt-6 block text-sm font-medium">
              Email o utente
              <input
                name="email"
                type="text"
                autoCapitalize="none"
                spellCheck={false}
                autoComplete="username"
                required
                className="mt-1 w-full rounded-xl border border-[#e4dccb] bg-white px-3 py-2.5 outline-none ring-[#1d6b3a] focus:ring-2"
              />
            </label>
            <label className="mt-4 block text-sm font-medium">
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className="mt-1 w-full rounded-xl border border-[#e4dccb] bg-white px-3 py-2.5 outline-none ring-[#1d6b3a] focus:ring-2"
              />
            </label>
          </>
        )}
        <button
          disabled={pending}
          className="mt-6 w-full rounded-xl bg-[#1d6b3a] px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Accesso…" : "Entra"}
        </button>
      </form>
    </main>
  );
}
