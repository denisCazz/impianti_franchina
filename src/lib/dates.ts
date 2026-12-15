import type { Deadline, DeadlineState, Impianto } from "./types";

const DAY = 1000 * 60 * 60 * 24;

export function formatDate(iso?: string | null) {
  if (!iso) return "—";
  const [year, month, day] = iso.slice(0, 10).split("-");
  if (!year || !month || !day) return iso;
  return `${day}/${month}/${year}`;
}

export function deadlineState(iso?: string | null, note?: string | null): DeadlineState {
  if (note && /non prevista/i.test(note)) return "na";
  if (!iso) return "empty";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${iso.slice(0, 10)}T00:00:00`);
  const diff = (target.getTime() - today.getTime()) / DAY;
  if (diff < 0) return "late";
  if (diff <= 45) return "soon";
  return "ok";
}

export function deadlines(impianto: Impianto): Deadline[] {
  return [
    {
      label: "Manutenzione",
      date: impianto.manutenzione,
      note: impianto.manutenzione_note,
      state: deadlineState(impianto.manutenzione, impianto.manutenzione_note),
    },
    {
      label: "Verifica periodica",
      date: impianto.verifica,
      note: impianto.verifica_note,
      state: deadlineState(impianto.verifica, impianto.verifica_note),
    },
    {
      label: "Certificazioni",
      date: impianto.certificazione,
      note: impianto.certificazione_note,
      state: deadlineState(impianto.certificazione, impianto.certificazione_note),
    },
  ];
}

export function worstDeadline(impianto: Impianto): Deadline | null {
  const items = deadlines(impianto).filter((item) => item.date);
  const rank: Record<DeadlineState, number> = { late: 0, soon: 1, ok: 2, na: 3, empty: 4 };
  items.sort((a, b) => rank[a.state] - rank[b.state] || (a.date || "").localeCompare(b.date || ""));
  return items[0] ?? null;
}

export function categoria(impianto: Pick<Impianto, "gruppo" | "sezione">) {
  if (impianto.gruppo === "archivio") return "Archivio";
  return impianto.sezione || "Altro";
}
