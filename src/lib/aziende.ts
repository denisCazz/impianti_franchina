export const AZIENDE = [
  "Gruppo Franchina",
  "Soc. Agricola Franchina",
  "Sobar Energia",
  "Sona Costruzioni",
  "CAP Carmagnola",
];

// Categoria dell'impianto: guida i filtri e i gruppi della lista.
export const SEZIONI = [
  "Biogas",
  "Fotovoltaico",
  "Elettrico",
  "Termico",
  "Stoccaggio ed essiccazione",
  "Irrigazione",
  "Altro",
];

// Cartelle di primo livello dell'archivio documenti (storage/documenti), se un giorno
// si importano file già organizzati per azienda.
export const ARCHIVE_FOLDERS: Record<string, string> = {
  "GRUPPO FRANCHINA": "Gruppo Franchina",
  "SOC. AGRICOLA FRANCHINA": "Soc. Agricola Franchina",
  "SOBAR ENERGIA": "Sobar Energia",
  "SONA COSTRUZIONI": "Sona Costruzioni",
  "CAP CARMAGNOLA": "CAP Carmagnola",
};
