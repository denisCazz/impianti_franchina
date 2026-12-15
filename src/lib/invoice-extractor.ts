import path from "path";
import { XMLParser } from "fast-xml-parser";

export type ExtractedVoce = {
  attivita: string;
  quantita: number | null;
  prezzo_unitario: number | null;
  costo: number;
  iva_percent: number | null;
};

export type ExtractedInvoice = {
  stato: "xml" | "ai" | "manuale" | "errore";
  message?: string;
  fornitore: string | null;
  numero: string | null;
  data: string | null;
  imponibile: number | null;
  iva: number | null;
  totale: number | null;
  voci: ExtractedVoce[];
  raw?: unknown;
};

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function toNum(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", ".").trim());
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function cleanText(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanDate(value: unknown): string | null {
  const s = cleanText(value);
  if (!s) return null;
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const it = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  if (it) return `${it[3]}-${it[2].padStart(2, "0")}-${it[1].padStart(2, "0")}`;
  return null;
}

function decodeDerLength(buf: Buffer, offset: number): { length: number | null; headerBytes: number } | null {
  if (offset >= buf.length) return null;
  const first = buf[offset];
  if (first === 0x80) return { length: null, headerBytes: 1 }; // indefinite length
  if ((first & 0x80) === 0) return { length: first, headerBytes: 1 };
  const numBytes = first & 0x7f;
  if (numBytes === 0 || numBytes > 4 || offset + 1 + numBytes > buf.length) return null;
  let length = 0;
  for (let i = 0; i < numBytes; i++) {
    length = (length << 8) | buf[offset + 1 + i];
  }
  return { length, headerBytes: 1 + numBytes };
}

function collectConstructedOctetStrings(buf: Buffer, start: number, end: number): Buffer[] {
  const chunks: Buffer[] = [];
  let pos = start;
  while (pos < end) {
    if (pos + 1 < end && buf[pos] === 0x00 && buf[pos + 1] === 0x00) {
      break;
    }
    const tag = buf[pos];
    const lenInfo = decodeDerLength(buf, pos + 1);
    if (!lenInfo) break;
    const contentStart = pos + 1 + lenInfo.headerBytes;
    if (lenInfo.length === null) {
      // indefinite length child
      const nested = collectConstructedOctetStrings(buf, contentStart, end);
      chunks.push(...nested);
      break;
    }
    const contentEnd = Math.min(end, contentStart + lenInfo.length);
    if (tag === 0x04) {
      chunks.push(buf.subarray(contentStart, contentEnd));
    } else if ((tag & 0x20) !== 0) {
      chunks.push(...collectConstructedOctetStrings(buf, contentStart, contentEnd));
    }
    pos = contentEnd;
  }
  return chunks;
}

function extractXmlFromP7m(raw: Buffer): string {
  let buf = raw;
  const asText = raw.toString("latin1");
  if (asText.includes("-----BEGIN")) {
    const b64 = asText
      .replace(/-----BEGIN[^-]+-----/g, "")
      .replace(/-----END[^-]+-----/g, "")
      .replace(/\s+/g, "");
    buf = Buffer.from(b64, "base64");
  }

  // First try scanning for an ASN.1 constructed or primitive OCTET STRING containing XML
  for (let i = 0; i < buf.length - 10; i++) {
    if (buf[i] === 0x24 || buf[i] === 0x04) {
      const lenInfo = decodeDerLength(buf, i + 1);
      if (!lenInfo) continue;
      const contentStart = i + 1 + lenInfo.headerBytes;
      const preview = buf.subarray(contentStart, Math.min(buf.length, contentStart + 200)).toString("utf8");
      if (preview.includes("<?xml") || preview.includes("FatturaElettronica")) {
        if (buf[i] === 0x04 && lenInfo.length !== null) {
          const payload = buf.subarray(contentStart, Math.min(buf.length, contentStart + lenInfo.length)).toString("utf8");
          if (payload.includes("FatturaElettronica")) return payload;
        }
        if (buf[i] === 0x24) {
          const limit = lenInfo.length === null ? buf.length : Math.min(buf.length, contentStart + lenInfo.length);
          const parts = collectConstructedOctetStrings(buf, contentStart, limit);
          const joined = Buffer.concat(parts).toString("utf8");
          if (joined.includes("FatturaElettronica")) return joined;
        }
      }
    }
  }

  // Fallback: locate XML tags directly if unchunked
  const utf8 = buf.toString("utf8");
  const startIdx = utf8.indexOf("<?xml") !== -1 ? utf8.indexOf("<?xml") : utf8.search(/<([a-z0-9_]+:)?FatturaElettronica/i);
  const endMatch = utf8.match(/<\/([a-z0-9_]+:)?FatturaElettronica>/i);
  if (startIdx !== -1 && endMatch && endMatch.index !== undefined) {
    return utf8.slice(startIdx, endMatch.index + endMatch[0].length);
  }
  throw new Error("Contenuto XML non trovato nel file P7M");
}

function parseFatturaPaXml(xmlText: string): ExtractedInvoice {
  const parser = new XMLParser({
    ignoreAttributes: true,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
  });

  const parsed = parser.parse(xmlText);
  const root = parsed?.FatturaElettronica;
  if (!root) {
    throw new Error("XML non riconosciuto come FatturaElettronica");
  }

  const header = root.FatturaElettronicaHeader;
  const anagrafica = header?.CedentePrestatore?.DatiAnagrafici?.Anagrafica;
  const fornitore =
    cleanText(anagrafica?.Denominazione) ||
    [cleanText(anagrafica?.Nome), cleanText(anagrafica?.Cognome)].filter(Boolean).join(" ") ||
    null;

  const bodies = toArray(root.FatturaElettronicaBody);
  const body = bodies[0];
  if (!body) {
    throw new Error("Corpo fattura mancante nell'XML");
  }

  const doc = body.DatiGenerali?.DatiGeneraliDocumento;
  const numero = cleanText(doc?.Numero) || null;
  const data = cleanDate(doc?.Data);
  const totaleDoc = toNum(doc?.ImportoTotaleDocumento);

  const riepiloghi = toArray(body.DatiBeniServizi?.DatiRiepilogo);
  let imponibileSum = 0;
  let ivaSum = 0;
  let hasRiepilogo = false;
  for (const r of riepiloghi) {
    const imp = toNum(r?.ImponibileImporto);
    const imposta = toNum(r?.Imposta);
    if (imp !== null) {
      imponibileSum += imp;
      hasRiepilogo = true;
    }
    if (imposta !== null) {
      ivaSum += imposta;
    }
  }

  const linee = toArray(body.DatiBeniServizi?.DettaglioLinee);
  const voci: ExtractedVoce[] = [];
  for (const line of linee) {
    const attivita = cleanText(line?.Descrizione);
    if (!attivita) continue;
    const quantita = toNum(line?.Quantita);
    const prezzoUnitario = toNum(line?.PrezzoUnitario);
    const prezzoTotale = toNum(line?.PrezzoTotale);
    const ivaPercent = toNum(line?.AliquotaIVA);
    const costo =
      prezzoTotale ??
      (prezzoUnitario !== null ? Math.round(prezzoUnitario * (quantita ?? 1) * 100) / 100 : 0);

    if (costo === 0 && prezzoUnitario === null && /^(rif\.|note|ddt|ordine)/i.test(attivita)) {
      continue;
    }

    voci.push({
      attivita,
      quantita,
      prezzo_unitario: prezzoUnitario,
      costo,
      iva_percent: ivaPercent,
    });
  }

  const imponibile = hasRiepilogo
    ? Math.round(imponibileSum * 100) / 100
    : voci.length > 0
      ? Math.round(voci.reduce((acc, v) => acc + v.costo, 0) * 100) / 100
      : null;
  const iva = hasRiepilogo ? Math.round(ivaSum * 100) / 100 : null;
  const totale =
    totaleDoc ??
    (imponibile !== null ? Math.round((imponibile + (iva ?? 0)) * 100) / 100 : null);

  return {
    stato: "xml",
    fornitore,
    numero,
    data,
    imponibile,
    iva,
    totale,
    voci,
  };
}

const EXTRACTION_PROMPT = `Analizza questa fattura italiana (relativa a manutenzione, riparazione, ricambi, verifiche, assicurazione o servizi per un impianto aziendale) ed estrai con precisione i dati principali e tutte le voci di spesa.

Regole:
- "fornitore": ragione sociale / nome officina o fornitore emittente.
- "numero": numero della fattura.
- "data": data documento in formato YYYY-MM-DD (null se assente).
- "imponibile": totale imponibile netto IVA (numero, null se non chiaro).
- "iva": totale imposta IVA (numero, null se non chiaro).
- "totale": totale documento finale da pagare (numero, null se non chiaro).
- "voci": elenco delle attività, lavorazioni, ricambi o servizi fatturati con il relativo costo imponibile di riga ("costo"). Escludi righe puramente informative a costo zero (es. "Rif. DDT ..."), a meno che non siano omaggi o note rilevanti. Se in una fattura è indicato solo un totale complessivo senza dettaglio righe, crea una singola voce descrittiva con quel costo.`;

function normalizeAiPayload(raw: Record<string, unknown>): ExtractedInvoice {
  const vociRaw = Array.isArray(raw.voci) ? raw.voci : [];
  const voci: ExtractedVoce[] = [];
  for (const item of vociRaw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const attivita = cleanText(row.attivita);
    if (!attivita) continue;
    const quantita = toNum(row.quantita);
    const prezzo_unitario = toNum(row.prezzo_unitario);
    const costo = toNum(row.costo) ?? 0;
    const iva_percent = toNum(row.iva_percent);
    voci.push({ attivita, quantita, prezzo_unitario, costo, iva_percent });
  }

  return {
    stato: "ai",
    fornitore: cleanText(raw.fornitore) || null,
    numero: cleanText(raw.numero) || null,
    data: cleanDate(raw.data),
    imponibile: toNum(raw.imponibile),
    iva: toNum(raw.iva),
    totale: toNum(raw.totale),
    voci,
    raw,
  };
}

async function extractWithGemini(bytes: Buffer, mimeType: string, apiKey: string): Promise<ExtractedInvoice> {
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: EXTRACTION_PROMPT },
            {
              inline_data: {
                mime_type: mimeType,
                data: bytes.toString("base64"),
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            fornitore: { type: "STRING", nullable: true },
            numero: { type: "STRING", nullable: true },
            data: { type: "STRING", nullable: true },
            imponibile: { type: "NUMBER", nullable: true },
            iva: { type: "NUMBER", nullable: true },
            totale: { type: "NUMBER", nullable: true },
            voci: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  attivita: { type: "STRING" },
                  quantita: { type: "NUMBER", nullable: true },
                  prezzo_unitario: { type: "NUMBER", nullable: true },
                  costo: { type: "NUMBER" },
                  iva_percent: { type: "NUMBER", nullable: true },
                },
                required: ["attivita", "costo"],
              },
            },
          },
          required: ["voci"],
        },
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Gemini HTTP ${response.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const jsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!jsonText) throw new Error("Risposta Gemini vuota");
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  return normalizeAiPayload(parsed);
}

async function extractWithOpenAI(
  bytes: Buffer,
  filename: string,
  mimeType: string,
  apiKey: string
): Promise<ExtractedInvoice> {
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4.1-mini";
  const b64 = bytes.toString("base64");
  const isPdf = mimeType === "application/pdf";

  const contentPart = isPdf
    ? {
        type: "input_file",
        filename,
        file_data: `data:application/pdf;base64,${b64}`,
      }
    : {
        type: "input_image",
        image_url: `data:${mimeType};base64,${b64}`,
      };

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      input: [
        {
          role: "user",
          content: [{ type: "input_text", text: EXTRACTION_PROMPT }, contentPart],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "fattura_estratta",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              fornitore: { type: ["string", "null"] },
              numero: { type: ["string", "null"] },
              data: { type: ["string", "null"] },
              imponibile: { type: ["number", "null"] },
              iva: { type: ["number", "null"] },
              totale: { type: ["number", "null"] },
              voci: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    attivita: { type: "string" },
                    quantita: { type: ["number", "null"] },
                    prezzo_unitario: { type: ["number", "null"] },
                    costo: { type: "number" },
                    iva_percent: { type: ["number", "null"] },
                  },
                  required: ["attivita", "quantita", "prezzo_unitario", "costo", "iva_percent"],
                },
              },
            },
            required: ["fornitore", "numero", "data", "imponibile", "iva", "totale", "voci"],
          },
        },
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`OpenAI HTTP ${response.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    output_text?: string;
    output?: Array<{ content?: Array<{ text?: string }> }>;
  };
  const jsonText =
    data.output_text ||
    data.output?.flatMap((o) => o.content || []).find((c) => c.text)?.text;
  if (!jsonText) throw new Error("Risposta OpenAI vuota");
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  return normalizeAiPayload(parsed);
}

export async function extractInvoiceData(
  filename: string,
  bytes: Buffer
): Promise<ExtractedInvoice> {
  const ext = path.extname(filename).toLowerCase();

  if (ext === ".xml") {
    try {
      return parseFatturaPaXml(bytes.toString("utf8"));
    } catch (error) {
      return {
        stato: "errore",
        message: error instanceof Error ? error.message : "Errore lettura XML",
        fornitore: null,
        numero: null,
        data: null,
        imponibile: null,
        iva: null,
        totale: null,
        voci: [],
      };
    }
  }

  if (ext === ".p7m") {
    try {
      const xml = extractXmlFromP7m(bytes);
      return parseFatturaPaXml(xml);
    } catch (error) {
      return {
        stato: "errore",
        message: error instanceof Error ? error.message : "Errore lettura P7M",
        fornitore: null,
        numero: null,
        data: null,
        imponibile: null,
        iva: null,
        totale: null,
        voci: [],
      };
    }
  }

  const supportedMime: Record<string, string> = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  };
  const mime = supportedMime[ext];
  if (!mime) {
    return {
      stato: "manuale",
      message: "Formato non estraibile automaticamente: compila la tabellina manualmente.",
      fornitore: null,
      numero: null,
      data: null,
      imponibile: null,
      iva: null,
      totale: null,
      voci: [],
    };
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  if (!geminiKey && !openaiKey) {
    return {
      stato: "manuale",
      message:
        "Fattura salvata. Per estrarre automaticamente righe e costi da PDF/foto configura GEMINI_API_KEY o OPENAI_API_KEY.",
      fornitore: null,
      numero: null,
      data: null,
      imponibile: null,
      iva: null,
      totale: null,
      voci: [],
    };
  }

  try {
    if (geminiKey) {
      return await extractWithGemini(bytes, mime, geminiKey);
    }
    return await extractWithOpenAI(bytes, filename, mime, openaiKey!);
  } catch (error) {
    return {
      stato: "errore",
      message: error instanceof Error ? error.message : "Estrazione AI non riuscita",
      fornitore: null,
      numero: null,
      data: null,
      imponibile: null,
      iva: null,
      totale: null,
      voci: [],
    };
  }
}
