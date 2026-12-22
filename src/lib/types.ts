export type Impianto = {
  id: number;
  numero: number | null;
  nome: string;
  tipo: string | null;
  codice: string;
  matricola: string | null;
  costruttore: string | null;
  modello: string | null;
  installazione: string | null;
  potenza: string | null;
  ubicazione: string | null;
  proprieta: string | null;
  manutentore: string | null;
  contratto: string | null;
  manutenzione: string | null;
  manutenzione_note: string | null;
  verifica: string | null;
  verifica_note: string | null;
  certificazione: string | null;
  certificazione_note: string | null;
  note: string;
  gruppo: string;
  azienda: string | null;
  sezione: string | null;
  cartelle: string[];
  updated_at: string;
};

export type Intervento = {
  id: number;
  impianto_id: number;
  data: string | null;
  descrizione: string;
  origine: string;
  created_at: string;
  autore: string | null;
};

export type Documento = {
  id: number;
  impianto_id: number | null;
  percorso: string;
  nome: string;
  cartella: string | null;
  bytes: number;
};

export type FatturaVoce = {
  id: number;
  fattura_id: number;
  ordine: number;
  attivita: string;
  quantita: number | null;
  prezzo_unitario: number | null;
  costo: number;
  iva_percent: number | null;
};

export type Fattura = {
  id: number;
  impianto_id: number;
  documento_id: number | null;
  documento_nome: string | null;
  fornitore: string | null;
  numero: string | null;
  data: string | null;
  imponibile: number | null;
  iva: number | null;
  totale: number | null;
  stato_estrazione: "xml" | "ai" | "manuale" | "errore";
  note: string;
  created_at: string;
  voci: FatturaVoce[];
};

export type DeadlineState = "late" | "soon" | "ok" | "na" | "empty";

export type Deadline = {
  label: string;
  date: string | null;
  note: string | null;
  state: DeadlineState;
};
