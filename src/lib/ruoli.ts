export type Ruolo = "admin" | "operatore";

export type Utente = {
  id: number;
  email: string;
  nome: string;
  ruolo: Ruolo;
  // Companies an operator can open. Ignored for admins, who see everything.
  aziende: string[];
  // Modules an operator can open; null = all of them. Ignored for admins.
  moduli: string[] | null;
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

// The parts of a plant an operator may see, chosen in Accessi. The plain card is always visible.
export const MODULI = [
  { id: "note", nome: "Note" },
  { id: "interventi", nome: "Interventi (quelli copiati dalle fatture riportano gli importi)" },
  { id: "fatture", nome: "Fatture" },
  { id: "documenti", nome: "Foto e documenti" },
] as const;
export type Modulo = (typeof MODULI)[number]["id"];

// moduli null = never chosen: everything, as before modules existed.
export function vedeModulo(user: Utente, modulo: Modulo) {
  return user.ruolo === "admin" || user.moduli === null || user.moduli.includes(modulo);
}
