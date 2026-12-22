export type Ruolo = "admin" | "operatore";

export type Utente = {
  id: number;
  email: string;
  nome: string;
  ruolo: Ruolo;
  // Companies an operator can open. Ignored for admins, who see everything.
  aziende: string[];
};

export const RUOLI: Array<{ value: Ruolo; label: string; descrizione: string }> = [
  { value: "operatore", label: "Operatore", descrizione: "Consulta le società abilitate; scrive solo note e interventi" },
  { value: "admin", label: "Admin", descrizione: "Vede e modifica tutto, gestisce le persone" },
];

// null = every company.
export function aziendeVisibili(user: Utente): string[] | null {
  return user.ruolo === "admin" ? null : user.aziende;
}

export function vedeAzienda(user: Utente, azienda: string | null | undefined) {
  return user.ruolo === "admin" || (!!azienda && user.aziende.includes(azienda));
}
