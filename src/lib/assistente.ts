// What the shared assistant (repo assistente-gestionale) can do on the plants. The chat, the
// voice messages and the Confirm button live there; data, checks and rules stay here.
import crypto from "crypto";
import { AZIENDE, SEZIONI } from "./aziende";
import { categoria, deadlines } from "./dates";
import { query } from "./db";
import { deleteStoredFile, readStoredFileBuffer, saveStoredFile } from "./files";
import { descrizioneFattura, eliminaFattura, euro, inserisciVoci, salvaFattura } from "./fatture";
import { dataIso } from "./integrazione";
import { extractInvoiceData, type ExtractedInvoice, type ExtractedVoce } from "./invoice-extractor";
import { getImpianto, listDocumenti, listFatture, listImpianti, listInterventi } from "./impianti";
import type { Impianto } from "./types";

// A message meant for the person: shown as it is, unlike unexpected errors.
export class Avviso extends Error {}
type Schema = Record<string, unknown>;
type FileChat = { nome: string; bytes: Buffer };
export type Contesto = {
  autore: string;
  file: Map<string, FileChat>;
  // plants touched by the action: the open page reloads if it shows one of them
  modificati: Set<number>;
  // files the assistant asked to see
  mostra: Array<{ nome: string; base64: string }>;
};
type Dati = Record<string, unknown>;
type Strumento = {
  nome: string;
  stato: string;
  descrizione: string;
  schema: Schema;
  // Irreversible actions: returns the question shown with the Confirm button.
  conferma?: (d: Dati) => Promise<string>;
  esegui: (d: Dati, c: Contesto) => Promise<unknown>;
};

const no = (message: string): never => {
  throw new Avviso(message);
};

// ---------- input ----------
const oggi = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
const it = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const norm = (value: unknown) =>
  String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const parole = (value: unknown) => norm(value).split(" ").filter(Boolean);
const contiene = (testo: unknown, d: Dati) => {
  const dove = norm(testo);
  return parole(d.testo).every((p) => dove.includes(p));
};
const testo = (value: unknown, max = 500) => (value == null ? null : String(value).trim().slice(0, max) || null);
const limite = (value: unknown, def: number, max: number) => Math.min(max, Math.max(1, Math.round(Number(value)) || def));

function data(d: Dati, campo: string) {
  if (d[campo] == null || d[campo] === "") return null;
  return dataIso(d[campo]) ?? no(`${campo}: data non valida, usa AAAA-MM-GG`);
}
function numero(d: Dati, campo: string, max = 9_999_999_999) {
  const value = d[campo];
  if (value == null || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > max) no(`${campo}: numero non valido`);
  return Math.round((value as number) * 100) / 100;
}
function intero(d: Dati, campo: string, max: number) {
  const n = numero(d, campo, max);
  if (n !== null && (!Number.isInteger(n) || n <= 0)) no(`${campo}: serve un numero intero positivo`);
  return n;
}
const scegli = (d: Dati, campo: string, valori: string[]) =>
  valori.includes(String(d[campo])) ? String(d[campo]) : no(`${campo}: scegli tra ${valori.join(", ")}`);
// Only the fields the model actually sent, so an update never blanks the others.
const dato = (d: Dati, campo: string) => d[campo] !== undefined;

async function impianto(id: unknown): Promise<Impianto> {
  const n = Number(id);
  return (Number.isInteger(n) && n > 0 && (await getImpianto(n))) || no("Impianto non trovato: usa l'id dell'elenco impianti");
}
const etichetta = (v: Pick<Impianto, "nome" | "matricola">) => `${v.nome}${v.matricola ? ` (matricola ${v.matricola})` : ""}`;
const link = (v: { id: number }) => `/impianti/${v.id}`;

const giorni = (iso: string) => Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(oggi())) / 864e5);
const attivo = (v: Impianto) => v.gruppo !== "archivio";
const SCADENZE = ["Manutenzione", "Verifica periodica", "Certificazioni"];
function scadenze(v: Impianto) {
  return deadlines(v)
    .filter((item) => item.state !== "na")
    .map((item) => ({ tipo: item.label, data: item.date, giorni: item.date ? giorni(item.date) : null, nota: item.note || undefined }));
}

async function matricolaLibera(matricola: unknown, escluso = 0) {
  if (!matricola) return;
  const dup = await query<{ id: number; nome: string }>(`SELECT id, nome FROM impianti WHERE upper(matricola) = upper($1) AND id <> $2 LIMIT 1`, [matricola, escluso]);
  if (dup.rows[0]) no(`Esiste già un impianto con matricola ${matricola}: ${dup.rows[0].nome}, id ${dup.rows[0].id}`);
}

// ---------- schemas ----------
const S = (description = "", extra: Schema = {}): Schema => ({ type: "string", ...(description && { description }), ...extra });
const N = (description = ""): Schema => ({ type: "number", ...(description && { description }) });
const O = (properties: Schema, required: string[] = []): Schema => ({ type: "object", properties, required });
const D = (description = "") => S(`${description} AAAA-MM-GG`.trim());
const IMPIANTO = { impianto_id: N("id dell'impianto, dall'elenco impianti") };
const PERIODO = { dal: D("Dal"), al: D("Al") };
const AZIENDA = S("Società", { enum: AZIENDE });

const TESTI = {
  nome: "Nome dell'impianto, es. Biogas Carmagnola", tipo: "Tipo, es. Cogeneratore", matricola: "Matricola", costruttore: "", modello: "", potenza: "Potenza o capacità, es. 250 kW",
  ubicazione: "Dove si trova", proprieta: "Proprietà o leasing", manutentore: "Ditta manutentrice", contratto: "Contratto di assistenza",
};
const DATE = { installazione: "Data di installazione", manutenzione: "Prossima manutenzione", verifica: "Prossima verifica periodica", certificazione: "Scadenza certificazioni" };
const NOTE = {
  manutenzione_note: 'Nota sulla manutenzione, es. la cadenza ("Non prevista" se l\'impianto non ne ha)', verifica_note: 'Nota sulla verifica ("Non prevista" se non serve)',
  certificazione_note: 'Nota sulle certificazioni: quali sono ("Non prevista" se non ne ha)',
};
const DATI_IMPIANTO: Schema = {
  azienda: AZIENDA, sezione: S("Categoria", { enum: SEZIONI }),
  ...Object.fromEntries(Object.entries({ ...TESTI, ...NOTE }).map(([k, v]) => [k, S(v)])),
  ...Object.fromEntries(Object.entries(DATE).map(([k, v]) => [k, D(v)])),
};
const PROSSIME = { prossima_manutenzione: SCADENZE[0], prossima_verifica: SCADENZE[1], prossima_certificazione: SCADENZE[2] };
const VOCI: Schema = {
  type: "array",
  description: "Righe della fattura, elenco completo",
  items: O({ attivita: S("Lavoro o ricambio"), quantita: N(), prezzo_unitario: N(), costo: N("Importo riga, IVA esclusa"), iva_percent: N() }, ["attivita", "costo"]),
};
const DATI_FATTURA: Schema = { fornitore: S(), numero: S("Numero fattura"), data: D("Data fattura"), imponibile: N(), iva: N("Importo IVA in euro"), totale: N("Totale IVA inclusa"), note: S(), voci: VOCI };

function campiImpianto(d: Dati) {
  const campi: Record<string, string | null> = {};
  for (const k of Object.keys(TESTI)) if (dato(d, k)) campi[k] = testo(d[k]);
  if ("nome" in campi && !campi.nome) no("Il nome non può essere vuoto");
  for (const k of Object.keys(DATE)) if (dato(d, k)) campi[k] = data(d, k);
  for (const k of Object.keys(NOTE)) if (dato(d, k)) campi[k] = testo(d[k], 2000);
  if (dato(d, "azienda")) campi.azienda = scegli(d, "azienda", AZIENDE);
  if (dato(d, "sezione")) campi.sezione = scegli(d, "sezione", SEZIONI);
  return campi;
}

function voci(d: Dati): ExtractedVoce[] | null {
  if (!dato(d, "voci")) return null;
  if (!Array.isArray(d.voci)) return no("voci deve essere un elenco");
  return d.voci.slice(0, 200).map((v: Dati) => ({
    attivita: testo(v?.attivita, 500) ?? no("Ogni voce ha bisogno di una descrizione"),
    quantita: numero(v, "quantita"),
    prezzo_unitario: numero(v, "prezzo_unitario"),
    costo: numero(v, "costo") ?? no("Ogni voce ha bisogno del costo"),
    iva_percent: numero(v, "iva_percent", 100),
  }));
}

function fileChat(c: Contesto, id: unknown) {
  return c.file.get(String(id)) ?? no("File non trovato in questa chat: chiedi all'utente di caricarlo di nuovo");
}
// Reading an invoice may cost an AI call: the assistant reads it first and registers it later.
const cache = globalThis as unknown as { fattureLette?: Map<string, ExtractedInvoice> };
async function leggi(file: FileChat) {
  const lette = (cache.fattureLette ??= new Map());
  const id = crypto.createHash("sha256").update(file.bytes).digest("hex");
  const nota = lette.get(id);
  if (nota) return nota;
  const fattura = await extractInvoiceData(file.nome, file.bytes);
  if (fattura.stato === "errore") return fattura;
  if (lette.size >= 50) lette.delete(lette.keys().next().value!);
  lette.set(id, fattura);
  return fattura;
}

const TABELLE = { intervento: "interventi", fattura: "fatture", documento: "documenti" } as const;
type Tipo = keyof typeof TABELLE;
async function daEliminare(d: Dati) {
  const tipo = scegli(d, "tipo", Object.keys(TABELLE)) as Tipo;
  const found = await query<Record<string, string | number | null>>(
    `SELECT t.*, v.nome AS impianto FROM ${TABELLE[tipo]} t JOIN impianti v ON v.id = t.impianto_id WHERE t.id = $1`,
    [intero(d, "id", 2_000_000_000)]
  );
  const row = found.rows[0] ?? no("Elemento non trovato: cerca prima il suo id");
  if (tipo === "intervento" && row.origine !== "manuale") no("Questo intervento non è stato inserito a mano e non si può eliminare");
  if (tipo === "documento" && String(row.percorso).startsWith("archivio/")) no("I file dell'archivio storico non sono eliminabili");
  if (tipo === "documento" && row.cartella === "Fatture") {
    const f = await query<{ id: number }>(`SELECT id FROM fatture WHERE documento_id = $1`, [row.id]);
    if (f.rows[0]) no(`È il file della fattura id ${f.rows[0].id}: elimina quella`);
  }
  return { tipo, row };
}

const strumenti: Strumento[] = [
  {
    nome: "elenca_impianti", stato: "Guardo gli impianti",
    descrizione: "Elenca gli impianti con i dati principali e le scadenze, filtrando per qualsiasi dato (costruttore, ditta manutentrice, ubicazione, potenza…). Per il solo nome basta l'elenco che hai già.",
    schema: O({ testo: S("Parole da cercare in tutti i dati"), azienda: AZIENDA, categoria: S("", { enum: [...SEZIONI, "Archivio"] }), limite: N("Predefinito 30, massimo 150") }),
    async esegui(d) {
      const rows = (await listImpianti(null)).filter(
        (v) => (!d.azienda || v.azienda === d.azienda) && (!d.categoria || categoria(v) === d.categoria) && contiene([...Object.keys(TESTI).map((k) => v[k as keyof typeof TESTI]), v.azienda, v.sezione, v.note].join(" "), d)
      );
      return {
        trovati: rows.length,
        impianti: rows.slice(0, limite(d.limite, 30, 150)).map((v) => ({
          id: v.id, nome: v.nome, azienda: v.azienda, categoria: categoria(v), tipo: v.tipo, matricola: v.matricola, costruttore: v.costruttore, modello: v.modello, potenza: v.potenza,
          ubicazione: v.ubicazione, manutentore: v.manutentore, documenti: v.documenti, scadenze: scadenze(v), link: link(v),
        })),
      };
    },
  },
  {
    nome: "scheda_impianto", stato: "Apro la scheda",
    descrizione: "Tutto su un impianto: dati, note, scadenze, interventi, fatture, documenti (con i loro id). Usala per il riepilogo di un impianto e prima di modificare o eliminare interventi, fatture o documenti.",
    schema: O(IMPIANTO, ["impianto_id"]),
    async esegui(d) {
      const v = await impianto(d.impianto_id);
      const [interventi, documenti, fatture] = await Promise.all([listInterventi(v.id), listDocumenti(v.id), listFatture(v.id)]);
      const { cartelle, codice, gruppo, updated_at, ...dati } = v;
      return {
        ...dati, categoria: categoria(v), scadenze: scadenze(v), link: link(v),
        interventi_totali: interventi.length,
        interventi: interventi.slice(0, 40).map((i) => ({ id: i.id, data: i.data, descrizione: i.descrizione.slice(0, 600), autore: i.autore ?? undefined, modificabile: i.origine === "manuale" })),
        spesa_fatture: euro(fatture.reduce((s, f) => s + (f.totale ?? (f.imponibile ?? 0) + (f.iva ?? 0)), 0)),
        fatture_totali: fatture.length,
        fatture: fatture.slice(0, 30).map(({ impianto_id, created_at, documento_nome, documento_id, ...f }) => ({ ...f, file: documento_id ? `/api/files/${documento_id}` : null })),
        documenti_totali: documenti.length,
        documenti: documenti.slice(0, 60).map((f) => ({ id: f.id, nome: f.nome, cartella: f.cartella, link: `/api/files/${f.id}` })),
      };
    },
  },
  {
    nome: "scadenze", stato: "Controllo le scadenze",
    descrizione: "Scadenze di manutenzione, verifica periodica e certificazioni degli impianti, divise tra già scadute e in arrivo. Senza date: già scadute e prossimi 45 giorni. Per i prossimi N giorni indica solo al, così restano anche le già scadute. giorni negativo = scaduta da. Dice anche per quali impianti manca la data.",
    schema: O({ ...PERIODO, solo_scadute: { type: "boolean" }, tipo: S("", { enum: SCADENZE }), azienda: AZIENDA }),
    async esegui(d) {
      const dal = data(d, "dal");
      const al = d.solo_scadute ? null : data(d, "al") ?? (dal ? null : new Date(Date.parse(oggi()) + 45 * 864e5).toISOString().slice(0, 10));
      const rows = (await listImpianti(null)).filter((v) => attivo(v) && (!d.azienda || v.azienda === d.azienda));
      const tutte = rows.flatMap((v) => scadenze(v).filter((s) => !d.tipo || s.tipo === d.tipo).map((s) => ({ impianto_id: v.id, impianto: etichetta(v), azienda: v.azienda, ...s, link: link(v) })));
      const elenco = tutte
        .filter((s) => s.data && (!dal || s.data >= dal) && (!al || s.data <= al) && (!d.solo_scadute || s.giorni! < 0))
        .sort((a, b) => a.data!.localeCompare(b.data!));
      const scadute = elenco.filter((s) => s.giorni! < 0);
      const inArrivo = elenco.filter((s) => s.giorni! >= 0);
      // A period starting today hides what is already late: say how many, or the answer becomes "nothing expired".
      const fuori = tutte.filter((s) => s.data && s.giorni! < 0).length - scadute.length;
      const senza = tutte.filter((s) => !s.data);
      return {
        periodo: { dal, al },
        scadute_totale: scadute.length, in_arrivo_totale: inArrivo.length,
        ...(fuori > 0 && { gia_scadute_fuori_dal_periodo: fuori }),
        in_arrivo: inArrivo.slice(0, 80),
        // Most recent first: very old dates are often just never updated.
        scadute: scadute.reverse().slice(0, 80),
        senza_data_totale: senza.length, senza_data: senza.map((s) => `${s.impianto}: ${s.tipo}`).slice(0, 100),
      };
    },
  },
  {
    nome: "recap", stato: "Preparo il riepilogo",
    descrizione: "Riepilogo degli impianti o di una società: quanti sono, scadenze, spese da fatture per impianto e fornitore, interventi nel periodo (predefinito: anno in corso). Usalo anche per domande sulle spese.",
    schema: O({ ...PERIODO, azienda: AZIENDA, ...IMPIANTO }),
    async esegui(d) {
      const dal = data(d, "dal") ?? `${oggi().slice(0, 4)}-01-01`;
      const al = data(d, "al") ?? oggi();
      const uno = d.impianto_id == null ? null : await impianto(d.impianto_id);
      const rows = (await listImpianti(null)).filter((v) => (!d.azienda || v.azienda === d.azienda) && (!uno || v.id === uno.id));
      const ids = rows.map((v) => v.id);
      const nomi = new Map(rows.map((v) => [v.id, v]));
      const spesa = `coalesce(sum(coalesce(totale, coalesce(imponibile, 0) + coalesce(iva, 0))), 0)::float8 AS spesa, count(*)::int AS fatture`;
      const dove = `impianto_id = ANY($1::int[]) AND data BETWEEN $2 AND $3`;
      const p = [ids, dal, al];
      const [totale, perImpianto, perFornitore, senzaData, interventi] = await Promise.all([
        query<{ spesa: number; fatture: number }>(`SELECT ${spesa} FROM fatture WHERE ${dove}`, p),
        query<{ impianto_id: number; spesa: number; fatture: number }>(`SELECT impianto_id, ${spesa} FROM fatture WHERE ${dove} GROUP BY impianto_id ORDER BY spesa DESC LIMIT 15`, p),
        query<{ fornitore: string; spesa: number; fatture: number }>(`SELECT coalesce(fornitore, 'Non indicato') AS fornitore, ${spesa} FROM fatture WHERE ${dove} GROUP BY 1 ORDER BY spesa DESC LIMIT 15`, p),
        query<{ n: number }>(`SELECT count(*)::int AS n FROM fatture WHERE impianto_id = ANY($1::int[]) AND data IS NULL`, [ids]),
        query<{ impianto_id: number; data: string; descrizione: string }>(`SELECT impianto_id, data, left(descrizione, 200) AS descrizione FROM interventi WHERE ${dove} ORDER BY data DESC, id DESC LIMIT 25`, p),
      ]);
      const conta = (list: string[]) => list.reduce<Record<string, number>>((acc, k) => ({ ...acc, [k]: (acc[k] || 0) + 1 }), {});
      const inUso = rows.filter(attivo);
      const tutte = inUso.flatMap((v) => scadenze(v).filter((s) => s.data).map((s) => ({ impianto: etichetta(v), ...s, link: link(v) })));
      const con = <T extends { impianto_id: number }>({ impianto_id, ...r }: T) => ({ impianto: etichetta(nomi.get(impianto_id)!), link: `/impianti/${impianto_id}`, ...r });
      return {
        periodo: { dal, al }, impianti: inUso.length,
        per_societa: conta(inUso.map((v) => v.azienda || "Senza società")), per_categoria: conta(inUso.map(categoria)),
        scadute_totale: tutte.filter((s) => s.giorni! < 0).length,
        scadute: tutte.filter((s) => s.giorni! < 0).sort((a, b) => b.giorni! - a.giorni!).slice(0, 60),
        entro_45_giorni: tutte.filter((s) => s.giorni! >= 0 && s.giorni! <= 45).sort((a, b) => a.giorni! - b.giorni!).slice(0, 60),
        spese: { ...totale.rows[0], per_impianto: perImpianto.rows.map(con), per_fornitore: perFornitore.rows, fatture_senza_data_escluse: senzaData.rows[0].n },
        interventi: interventi.rows.map(con),
      };
    },
  },
  {
    nome: "cerca", stato: "Cerco",
    descrizione: "Cerca tra tutti gli impianti fatture (fornitore, numero, lavori), interventi (descrizione) o documenti (nome file, es. certificato, contratto, manuale). Con gli id e i link ai file.",
    schema: O({ in: S("", { enum: ["fatture", "interventi", "documenti"] }), testo: S("Parole da cercare, tutte presenti"), ...IMPIANTO, ...PERIODO, limite: N("Predefinito 20, massimo 100") }, ["in"]),
    async esegui(d) {
      const dove = scegli(d, "in", ["fatture", "interventi", "documenti"]);
      const sql = {
        fatture: `SELECT t.id, t.impianto_id, t.data, t.fornitore, t.numero, t.totale::float8 AS totale, t.imponibile::float8 AS imponibile, t.documento_id AS file,
                    left((SELECT string_agg(attivita, '; ' ORDER BY ordine) FROM fattura_voci WHERE fattura_id = t.id), 500) AS voci FROM fatture t`,
        interventi: `SELECT t.id, t.impianto_id, t.data, left(t.descrizione, 600) AS descrizione, t.autore FROM interventi t`,
        documenti: `SELECT t.id, t.impianto_id, NULL::date AS data, t.nome, t.cartella, t.id AS file FROM documenti t`,
      }[dove]!;
      const id = d.impianto_id == null ? null : (await impianto(d.impianto_id)).id;
      const [found, impianti] = await Promise.all([
        query<{ id: number; impianto_id: number | null; data: string | null; file?: number | null; totale?: number | null } & Record<string, unknown>>(
          `SELECT * FROM (${sql}) r WHERE ($1::int IS NULL OR impianto_id = $1) AND ($2::date IS NULL OR data >= $2) AND ($3::date IS NULL OR data <= $3) ORDER BY data DESC NULLS LAST, id DESC`,
          [id, data(d, "dal"), data(d, "al")]
        ),
        listImpianti(null),
      ]);
      const nomi = new Map(impianti.map((v) => [v.id, v]));
      const rows = found.rows
        .map(({ impianto_id, file, ...r }) => {
          const v = impianto_id ? nomi.get(impianto_id) : undefined;
          return { ...r, impianto: v ? etichetta(v) : "Non abbinato", impianto_link: v && link(v), file: file ? `/api/files/${file}` : undefined };
        })
        .filter((r) => contiene(Object.values(r).join(" "), d));
      return { trovati: rows.length, ...(dove === "fatture" && { somma_totali: euro(rows.reduce((s, r) => s + Number(r.totale ?? 0), 0)) }), risultati: rows.slice(0, limite(d.limite, 20, 100)) };
    },
  },
  {
    nome: "leggi_documento", stato: "Leggo il documento",
    descrizione: "Apre un PDF o una foto già in archivio per leggerne il contenuto (es. certificato, contratto, manuale).",
    schema: O({ documento_id: N("id del documento") }, ["documento_id"]),
    async esegui(d, c) {
      const doc = (await query<{ nome: string; percorso: string; bytes: number }>(`SELECT nome, percorso, bytes FROM documenti WHERE id = $1`, [intero(d, "documento_id", 2_000_000_000)])).rows[0] ?? no("Documento non trovato");
      if (!/\.(pdf|jpe?g|png|webp|gif)$/i.test(doc.nome)) no("Posso leggere solo PDF e foto");
      if (doc.bytes > 20e6) no("Il documento è troppo grande per leggerlo qui");
      const bytes = await readStoredFileBuffer(doc.percorso).catch(() => no("Il file non è più disponibile"));
      c.mostra.push({ nome: doc.nome, base64: bytes.toString("base64") });
      return { nome: doc.nome, contenuto: "nel messaggio che segue" };
    },
  },
  {
    nome: "crea_impianto", stato: "Aggiungo l'impianto",
    descrizione: "Crea un impianto nuovo. Servono nome, società e categoria; compila anche tutto il resto che conosci (dal messaggio, dalla targhetta o dal documento).",
    schema: O({ ...DATI_IMPIANTO, note: S("Note libere") }, ["nome", "azienda", "sezione"]),
    async esegui(d, c) {
      const campi = campiImpianto({ ...d, azienda: d.azienda ?? "", sezione: d.sezione ?? "", nome: d.nome ?? "" });
      await matricolaLibera(campi.matricola);
      campi.note = testo(d.note, 10000) ?? "";
      campi.gruppo = "impianto";
      campi.codice = `IMP-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      const nomi = Object.keys(campi);
      const created = await query<{ id: number }>(
        `INSERT INTO impianti (${nomi.join(", ")}, numero)
         VALUES (${nomi.map((_, i) => `$${i + 1}`).join(", ")},
           (SELECT coalesce(max(numero), 0) + 1 FROM impianti WHERE azienda = $${nomi.length + 1} AND sezione = $${nomi.length + 2}))
         RETURNING id`,
        [...Object.values(campi), campi.azienda, campi.sezione]
      );
      const v = await impianto(created.rows[0].id);
      c.modificati.add(v.id);
      return { creato: etichetta(v), impianto_id: v.id, link: link(v) };
    },
  },
  {
    nome: "modifica_impianto", stato: "Aggiorno l'impianto",
    descrizione: "Cambia solo i campi indicati; una stringa vuota svuota il campo. Per una manutenzione o verifica appena fatta usa salva_intervento, che aggiorna anche la scadenza.",
    schema: O({ ...IMPIANTO, ...DATI_IMPIANTO }, ["impianto_id"]),
    async esegui(d, c) {
      const v = await impianto(d.impianto_id);
      const campi = campiImpianto(d);
      const nomi = Object.keys(campi);
      if (!nomi.length) no("Nessun campo da modificare");
      if (campi.matricola) await matricolaLibera(campi.matricola, v.id);
      const azienda = "azienda" in campi ? campi.azienda : v.azienda;
      const sezione = "sezione" in campi ? campi.sezione : v.sezione;
      const params: unknown[] = [v.id, ...Object.values(campi)];
      let numeroSql = "";
      if (azienda !== v.azienda || sezione !== v.sezione) {
        // Numbers are per company and section: a moved plant takes the next free one there.
        params.push(azienda, sezione);
        numeroSql = `, numero = (SELECT coalesce(max(x.numero), 0) + 1 FROM impianti x WHERE x.azienda = $${params.length - 1} AND x.sezione IS NOT DISTINCT FROM $${params.length})`;
      }
      await query(`UPDATE impianti SET ${nomi.map((k, i) => `${k} = $${i + 2}`).join(", ")}${numeroSql}, updated_at = now() WHERE id = $1`, params);
      c.modificati.add(v.id);
      const prima = v as unknown as Dati;
      return { impianto: etichetta(v), link: link(v), modifiche: Object.fromEntries(nomi.map((k) => [k, { prima: prima[k] ?? null, dopo: campi[k] }])) };
    },
  },
  {
    nome: "aggiungi_nota", stato: "Scrivo la nota", descrizione: "Aggiunge un testo in fondo alle note libere dell'impianto. Con sostituisci riscrive tutte le note: solo se l'utente lo chiede.",
    schema: O({ ...IMPIANTO, testo: S(), sostituisci: { type: "boolean" } }, ["impianto_id", "testo"]),
    async esegui(d, c) {
      const v = await impianto(d.impianto_id);
      const nuova = testo(d.testo, 10000) ?? "";
      if (!nuova && !d.sostituisci) no("Nota vuota");
      const prima = v.note.trimEnd();
      await query(`UPDATE impianti SET note = $2, updated_at = now() WHERE id = $1`, [v.id, d.sostituisci || !prima ? nuova : `${prima}\n${nuova}`]);
      c.modificati.add(v.id);
      return { impianto: etichetta(v), link: link(v), ...(d.sostituisci === true && { note_precedenti: v.note }) };
    },
  },
  {
    nome: "salva_intervento", stato: "Registro l'intervento",
    descrizione: "Registra un lavoro sull'impianto: manutenzione, verifica, riparazione, guasto, taratura… Metti nella descrizione ditta, ore e costo se detti. Con prossima_* aggiorna anche la scadenza, da indicare solo se l'utente o il documento dicono la nuova data o la cadenza. Con id corregge un intervento inserito a mano.",
    schema: O({
      ...IMPIANTO, id: N("Solo per correggere"), data: D("Data, oggi se non detta"), descrizione: S(),
      ...Object.fromEntries(Object.entries(PROSSIME).map(([k, v]) => [k, D(`Nuova scadenza: ${v.toLowerCase()}.`)])),
    }, ["impianto_id", "descrizione"]),
    async esegui(d, c) {
      const v = await impianto(d.impianto_id);
      const descrizione = testo(d.descrizione, 5000) ?? no("Manca la descrizione");
      const quando = data(d, "data");
      // Read every date first: a wrong one must not leave the job half saved.
      const nuove = Object.keys(PROSSIME).map((k) => data(d, k));
      if (d.id != null) {
        const done = await query(`UPDATE interventi SET descrizione = $3, data = COALESCE($4, data) WHERE id = $1 AND impianto_id = $2 AND origine = 'manuale'`, [intero(d, "id", 2_000_000_000), v.id, descrizione, quando]);
        if (!done.rowCount) no("Intervento non trovato, o non inserito a mano e quindi non modificabile");
      } else {
        await query(`INSERT INTO interventi (impianto_id, data, descrizione, origine, autore) VALUES ($1, $2, $3, 'manuale', $4)`, [v.id, quando ?? oggi(), descrizione, c.autore]);
      }
      if (nuove.some(Boolean)) {
        await query(
          `UPDATE impianti SET manutenzione = COALESCE($2, manutenzione), verifica = COALESCE($3, verifica), certificazione = COALESCE($4, certificazione), updated_at = now() WHERE id = $1`,
          [v.id, ...nuove]
        );
      }
      c.modificati.add(v.id);
      return { impianto: etichetta(v), descrizione, scadenze_prima: nuove.some(Boolean) ? scadenze(v) : undefined, scadenze_attuali: scadenze(await impianto(v.id)), link: link(v) };
    },
  },
  {
    nome: "allega_documenti", stato: "Allego i file",
    descrizione: "Salva nei documenti di un impianto i file caricati in chat (certificati, contratti, schemi, manuali, foto). Per le fatture usa registra_fattura. Dai un nome chiaro quando quello originale non dice nulla.",
    schema: O({ ...IMPIANTO, file: { type: "array", items: O({ file_id: S(), nome: S("Nome da mostrare, senza estensione") }, ["file_id"]) } }, ["impianto_id", "file"]),
    async esegui(d, c) {
      const v = await impianto(d.impianto_id);
      if (!Array.isArray(d.file) || !d.file.length) no("Nessun file indicato");
      const files = (d.file as Dati[]).map((item) => ({ file: fileChat(c, item?.file_id), nome: testo(item.nome, 150) }));
      const salvati = [];
      for (const { file, nome } of files) {
        const finale = nome ? nomeDocumento(nome, file.nome) : file.nome;
        const gia = await query<{ id: number }>(`SELECT id FROM documenti WHERE impianto_id = $1 AND nome = $2 AND bytes = $3 LIMIT 1`, [v.id, finale, file.bytes.length]);
        if (gia.rows[0]) {
          salvati.push({ id: gia.rows[0].id, nome: finale, gia_presente: true });
          continue;
        }
        const saved = await saveStoredFile("uploads", v.codice, file.nome, file.bytes);
        const doc = await query<{ id: number }>(
          `INSERT INTO documenti (impianto_id, percorso, nome, cartella, bytes) VALUES ($1, $2, $3, 'Caricati dall''app', $4)
           ON CONFLICT (percorso) DO UPDATE SET bytes = EXCLUDED.bytes, nome = EXCLUDED.nome RETURNING id`,
          [v.id, saved.percorso, finale, file.bytes.length]
        );
        salvati.push({ id: doc.rows[0].id, nome: finale, link: `/api/files/${doc.rows[0].id}` });
      }
      c.modificati.add(v.id);
      return { impianto: etichetta(v), documenti: salvati, link: link(v) };
    },
  },
  {
    nome: "rinomina_documento", stato: "Rinomino il documento", descrizione: "Cambia il nome mostrato di un documento.",
    schema: O({ documento_id: N(), nome: S("Nuovo nome, senza estensione") }, ["documento_id", "nome"]),
    async esegui(d, c) {
      const doc = (await query<{ id: number; nome: string; impianto_id: number | null }>(`SELECT id, nome, impianto_id FROM documenti WHERE id = $1`, [intero(d, "documento_id", 2_000_000_000)])).rows[0] ?? no("Documento non trovato");
      const nome = nomeDocumento(testo(d.nome, 150) ?? no("Nome vuoto"), doc.nome);
      await query(`UPDATE documenti SET nome = $2 WHERE id = $1`, [doc.id, nome]);
      if (doc.impianto_id) c.modificati.add(doc.impianto_id);
      return { prima: doc.nome, dopo: nome };
    },
  },
  {
    nome: "leggi_fattura", stato: "Leggo la fattura",
    descrizione: "Estrae fornitore, numero, data, importi e righe da una fattura caricata in chat (PDF, foto, XML, P7M) senza salvarla. Usala per capire di quale impianto è, soprattutto con XML e P7M.",
    schema: O({ file_id: S() }, ["file_id"]),
    async esegui(d, c) {
      const { raw, ...fattura } = await leggi(fileChat(c, d.file_id));
      return fattura;
    },
  },
  {
    nome: "registra_fattura", stato: "Registro la fattura",
    descrizione: "Registra una fattura su un impianto. Con file_id legge da sola dati e righe e archivia il file: indica gli altri campi solo per correggerli. Senza file registra i dati detti dall'utente. Fattura che riguarda più impianti: una registrazione per impianto, ognuna solo con le sue voci. crea_intervento la riporta anche tra gli interventi.",
    schema: O({ ...IMPIANTO, file_id: S("File caricato in chat"), ...DATI_FATTURA, crea_intervento: { type: "boolean" }, forza: { type: "boolean", description: "Registra anche se risulta un doppione, solo se l'utente lo conferma" } }, ["impianto_id"]),
    async esegui(d, c) {
      const v = await impianto(d.impianto_id);
      const file = d.file_id == null ? null : fileChat(c, d.file_id);
      const letta: ExtractedInvoice = file ? await leggi(file) : { stato: "manuale", fornitore: null, numero: null, data: null, imponibile: null, iva: null, totale: null, voci: [] };
      const righe = voci(d);
      const dati: ExtractedInvoice = { ...letta, voci: righe ?? letta.voci };
      if (righe) {
        // Only some lines belong to this plant: the amounts follow them, not the whole invoice.
        dati.imponibile = Math.round(righe.reduce((s, r) => s + r.costo, 0) * 100) / 100;
        dati.iva = Math.round(righe.reduce((s, r) => s + (r.costo * (r.iva_percent ?? 22)) / 100, 0) * 100) / 100;
        dati.totale = Math.round((dati.imponibile + dati.iva) * 100) / 100;
      }
      if (dato(d, "fornitore")) dati.fornitore = testo(d.fornitore);
      if (dato(d, "numero")) dati.numero = testo(d.numero);
      if (dato(d, "data")) dati.data = data(d, "data");
      for (const k of ["imponibile", "iva", "totale"] as const) if (dato(d, k)) dati[k] = numero(d, k);
      if (dato(d, "note")) dati.message = testo(d.note, 2000) ?? "";
      if (!file && dati.totale === null && dati.imponibile === null) no("Senza file serve almeno l'importo");
      if (!file) dati.data ??= oggi();
      if (dati.numero && !d.forza) {
        const dup = await query<{ id: number; impianto_id: number }>(
          `SELECT id, impianto_id FROM fatture WHERE impianto_id = $1 AND lower(numero) = lower($2) AND data IS NOT DISTINCT FROM $3 AND lower(coalesce(fornitore, '')) = lower($4) LIMIT 1`,
          [v.id, dati.numero, dati.data, dati.fornitore ?? ""]
        );
        if (dup.rows[0]) no(`Questa fattura è già registrata su ${etichetta(v)} (id ${dup.rows[0].id}). Chiedi all'utente se registrarla di nuovo`);
      }
      const id = await salvaFattura(v, dati, file ? { nome: file.nome, bytes: file.bytes } : undefined);
      c.modificati.add(v.id);
      const fattura = (await listFatture(v.id)).find((f) => f.id === id)!;
      if (d.crea_intervento) await query(`INSERT INTO interventi (impianto_id, data, descrizione, origine, autore) VALUES ($1, $2, $3, 'manuale', $4)`, [v.id, fattura.data, descrizioneFattura(fattura), c.autore]);
      return {
        fattura_id: id, impianto: etichetta(v), fornitore: fattura.fornitore, numero: fattura.numero, data: fattura.data, totale: fattura.totale, voci: fattura.voci.map((x) => `${x.attivita}: ${euro(x.costo)}`),
        ...(["errore", "manuale"].includes(dati.stato) && file && { avviso: "File archiviato ma dati non letti in automatico: completali con modifica_fattura o chiedili" }), link: link(v),
      };
    },
  },
  {
    nome: "modifica_fattura", stato: "Correggo la fattura", descrizione: "Corregge i dati di una fattura registrata: cambia solo i campi indicati; voci sostituisce tutto l'elenco. Con impianto_id la sposta su un altro impianto.",
    schema: O({ fattura_id: N(), impianto_id: N("Solo per spostarla su questo impianto"), ...DATI_FATTURA }, ["fattura_id"]),
    async esegui(d, c) {
      const id = intero(d, "fattura_id", 2_000_000_000);
      const old = (await query<{ impianto_id: number; documento_id: number | null }>(`SELECT impianto_id, documento_id FROM fatture WHERE id = $1`, [id])).rows[0] ?? no("Fattura non trovata");
      const v = await impianto(d.impianto_id ?? old.impianto_id);
      const righe = voci(d);
      const campi: Record<string, unknown> = { impianto_id: v.id };
      if (dato(d, "fornitore")) campi.fornitore = testo(d.fornitore);
      if (dato(d, "numero")) campi.numero = testo(d.numero);
      if (dato(d, "data")) campi.data = data(d, "data");
      if (dato(d, "note")) campi.note = testo(d.note, 2000) ?? "";
      for (const k of ["imponibile", "iva", "totale"]) if (dato(d, k)) campi[k] = numero(d, k);
      await query(`UPDATE fatture SET ${Object.keys(campi).map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = now() WHERE id = $1`, [id, ...Object.values(campi)]);
      if (old.documento_id) await query(`UPDATE documenti SET impianto_id = $2 WHERE id = $1`, [old.documento_id, v.id]);
      if (righe) {
        await query(`DELETE FROM fattura_voci WHERE fattura_id = $1`, [id]);
        await inserisciVoci(id!, righe);
      }
      c.modificati.add(v.id).add(old.impianto_id);
      const { voci: elenco, fornitore, numero: n, data: quando, imponibile, iva, totale } = (await listFatture(v.id)).find((f) => f.id === id)!;
      return { impianto: etichetta(v), fornitore, numero: n, data: quando, imponibile, iva, totale, voci: elenco.length, link: link(v) };
    },
  },
  {
    nome: "elimina", stato: "Elimino",
    descrizione: "Elimina per sempre un intervento, una fattura (con il suo file) o un documento. L'utente vede un pulsante di conferma: non chiederla a parole.",
    schema: O({ tipo: S("", { enum: Object.keys(TABELLE) }), id: N("id dell'elemento") }, ["tipo", "id"]),
    async conferma(d) {
      const { tipo, row } = await daEliminare(d);
      const cosa = {
        intervento: [it(row.data as string), String(row.descrizione).slice(0, 200)],
        fattura: [row.fornitore, row.numero && `n. ${row.numero}`, it(row.data as string), row.totale != null && euro(Number(row.totale))],
        documento: [row.nome],
      }[tipo].filter(Boolean).join(" · ");
      return `Eliminare per sempre ${{ intervento: "l'intervento", fattura: "la fattura", documento: "il documento" }[tipo]} ${cosa} di ${row.impianto}?`;
    },
    async esegui(d, c) {
      const { tipo, row } = await daEliminare(d);
      const impiantoId = Number(row.impianto_id);
      if (tipo === "fattura") await eliminaFattura(Number(row.id));
      else {
        if (tipo === "documento") await deleteStoredFile(String(row.percorso));
        await query(`DELETE FROM ${TABELLE[tipo]} WHERE id = $1`, [row.id]);
      }
      c.modificati.add(impiantoId);
      const v = await impianto(impiantoId);
      return { eliminato: tipo, impianto: etichetta(v) };
    },
  },
];

function nomeDocumento(nome: string, originale: string) {
  const ext = /\.[a-z0-9]{1,5}$/i.exec(originale)?.[0] ?? "";
  const pulito = nome.replace(/[\\/\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  return ext && !pulito.toLowerCase().endsWith(ext.toLowerCase()) ? pulito + ext : pulito;
}

const ISTRUZIONI = `Impianti (biogas, fotovoltaico, elettrici, termici, stoccaggio, irrigazione): dati, scadenze, interventi, fatture, documenti, note, riepiloghi.
- Riconosci l'impianto dall'elenco qui sotto anche se il nome è impreciso. Se più impianti possono corrispondere, chiedi quale citando società e ubicazione.
- Un impianto non si elimina dalla chat. Persone e ruoli si gestiscono nell'app, alla pagina Persone.
- Le scadenze sono tre: manutenzione, verifica periodica, certificazioni. Dopo una manutenzione o verifica fatta, se la data della prossima non è detta né scritta sul documento, registra l'intervento e chiedila: non calcolarla da solo.
- Qui non ci sono letture in tempo reale: se chiedono produzione, consumi o stato di funzionamento, di' che l'app non li ha.
- Sulle scadenze di' sempre per prima cosa quante sono già scadute e quante in arrivo, con i totali dello strumento, poi due elenchi separati. Se ne mostri solo una parte, di' quante altre SCADUTE e quante altre in arrivo restano. Se mancano le date dillo: senza data non vuol dire in regola.
File caricati:
- Fattura o ricevuta → registra_fattura. L'impianto si ricava dal messaggio, dalla pagina aperta o dal documento (per XML e P7M usa leggi_fattura). Se non si capisce, chiedi.
- Rapporto di manutenzione o verbale di verifica → salva_intervento con i dati letti e la prossima scadenza se scritta, e allega il file.
- Certificato → allega il file e aggiorna la scadenza certificazioni se scritta.
- Foto della targhetta → compila i dati mancanti (matricola, costruttore, modello, potenza) e allega il file.
- Altro → allega_documenti con un nome chiaro.`;
const ESEMPI = ["Cosa scade sugli impianti?", "Fammi il recap degli impianti", "Quanto abbiamo speso per gli impianti quest'anno?"];
const ESEMPI_IMPIANTO = ["Fammi il recap di questo impianto", "Quando scadono manutenzione e verifica?", "Quanto abbiamo speso per questo impianto?"];

export async function descrivi(pagina: unknown) {
  const impianti = (await listImpianti(null)).filter(attivo);
  const id = Number(/^\/impianti\/(\d{1,9})$/.exec(String(pagina ?? ""))?.[1]);
  const aperto = id ? await getImpianto(id) : null;
  return {
    nome: "Impianti",
    istruzioni: ISTRUZIONI,
    contesto: `Elenco impianti (id | nome | categoria | società | ubicazione):\n${impianti.map((v) => `${v.id} | ${v.nome} | ${categoria(v)} | ${v.azienda || "-"} | ${v.ubicazione || "-"}`).join("\n") || "nessun impianto ancora inserito"}`,
    vocabolario: `Impianto, biogas, cogeneratore, fotovoltaico, inverter, essiccatoio, manutenzione, verifica periodica, certificazione. ${impianti.map((v) => v.nome).join(", ")}`,
    pagina: aperto ? `scheda dell'impianto id ${aperto.id}, ${etichetta(aperto)}` : null,
    esempi: aperto ? ESEMPI_IMPIANTO : ESEMPI,
    strumenti: strumenti.map((s) => ({ nome: s.nome, stato: s.stato, descrizione: s.descrizione, schema: s.schema, conferma: Boolean(s.conferma) })),
  };
}

const strumento = (nome: unknown) => strumenti.find((s) => s.nome === nome) ?? no("Strumento inesistente");
const oggetto = (dati: unknown): Dati => (dati && typeof dati === "object" && !Array.isArray(dati) ? (dati as Dati) : no("Dati non validi"));

export async function conferma(nome: unknown, dati: unknown) {
  const s = strumento(nome);
  return { testo: await (s.conferma ?? (() => no("Questa azione non richiede conferma")))(oggetto(dati)) };
}

export async function esegui(nome: unknown, dati: unknown, file: Contesto["file"], autore: string) {
  const c: Contesto = { autore, file, modificati: new Set(), mostra: [] };
  const risultato = await strumento(nome).esegui(oggetto(dati), c);
  return { risultato, mostra: c.mostra, modificati: [...c.modificati].map((id) => `/impianti/${id}`) };
}
