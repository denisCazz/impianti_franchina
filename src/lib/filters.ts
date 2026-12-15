import { AZIENDE, SEZIONI } from "./aziende";
import { categoria, deadlines } from "./dates";
import type { Impianto } from "./types";

export const CATEGORIE = [...SEZIONI, "Scadenze"];

export type Filtri = { azienda: string | null; categoria: string | null; q: string };

export type SearchParams = Record<string, string | string[] | undefined>;

export function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function parseFiltri(params: SearchParams): Filtri {
  const one = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  return {
    azienda: AZIENDE.find((name) => slugify(name) === one("azienda")) ?? null,
    categoria: CATEGORIE.find((name) => slugify(name) === one("categoria")) ?? null,
    q: one("q").trim(),
  };
}

export function queryString(filtri: Filtri) {
  const params = new URLSearchParams();
  if (filtri.azienda) params.set("azienda", slugify(filtri.azienda));
  if (filtri.categoria) params.set("categoria", slugify(filtri.categoria));
  if (filtri.q) params.set("q", filtri.q);
  return params.toString();
}

export function homeHref(filtri: Filtri, patch: Partial<Filtri> = {}) {
  const qs = queryString({ ...filtri, ...patch });
  return qs ? `/?${qs}` : "/";
}

export function byAzienda<T extends Pick<Impianto, "azienda">>(rows: T[], azienda: string | null) {
  return azienda ? rows.filter((row) => row.azienda === azienda) : rows;
}

export function applyFiltri<T extends Impianto>(rows: T[], filtri: Filtri) {
  const q = filtri.q.toLowerCase();
  return byAzienda(rows, filtri.azienda).filter((row) => {
    if (filtri.categoria === "Scadenze") {
      if (!deadlines(row).some((item) => item.state === "late" || item.state === "soon")) return false;
    } else if (filtri.categoria && categoria(row) !== filtri.categoria) return false;
    if (!q) return true;
    return [row.nome, row.matricola, row.costruttore, row.modello, row.tipo, row.ubicazione, row.manutentore, row.codice, row.azienda, row.sezione]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}
