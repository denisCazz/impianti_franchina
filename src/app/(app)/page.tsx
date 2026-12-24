import Link from "next/link";
import { redirect } from "next/navigation";
import { ImpiantiExplorer } from "@/components/ImpiantiBoard";
import { NuovoImpianto } from "@/components/NuovoImpianto";
import { currentUser } from "@/lib/auth";
import { ARCHIVE_FOLDERS } from "@/lib/aziende";
import { parseFiltri, type SearchParams } from "@/lib/filters";
import { aziendeVisibili, vedeModulo } from "@/lib/ruoli";
import type { Documento } from "@/lib/types";
import { listLooseDocumenti, listImpianti } from "@/lib/impianti";

export const dynamic = "force-dynamic";

function aziendaOf(file: Documento) {
  if (!file.percorso.startsWith("archivio/")) return "Altri";
  const top = file.percorso.slice("archivio/".length).split("/")[0];
  return ARCHIVE_FOLDERS[top] || "Altri";
}

export default async function HomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const admin = user.ruolo === "admin";
  const filtri = parseFiltri(await searchParams);
  const [rows, loose] = await Promise.all([listImpianti(aziendeVisibili(user)), admin ? listLooseDocumenti() : []]);
  // The list goes to the browser whole: what this person may not see leaves the server empty.
  const visibili = rows.map((row) => ({
    ...row,
    ...(!vedeModulo(user, "note") && { note: "" }),
    ...(!vedeModulo(user, "documenti") && { documenti: 0, foto: 0 }),
  }));
  const looseGroups = new Map<string, Documento[]>();
  for (const file of loose) {
    const key = aziendaOf(file);
    looseGroups.set(key, [...(looseGroups.get(key) || []), file]);
  }

  return (
    <main>
      <div className="mb-5 flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tutti gli impianti</h1>
          <p className="text-sm text-[#5c564c]">Apri una scheda per scadenze, interventi e documenti.</p>
        </div>
        {admin && <NuovoImpianto />}
      </div>
      <ImpiantiExplorer rows={visibili} initial={filtri} />
      {loose.length > 0 && (
        <section className="mt-6 rounded-2xl border border-[#e4dccb] bg-[#fffdf8] p-4">
          <h2 className="font-semibold">Documenti non abbinati a un impianto</h2>
          <div className="mt-3 space-y-4">
            {[...looseGroups.entries()].map(([azienda, files]) => (
              <div key={azienda}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#7a7368]">{azienda}</h3>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {files.map((file) => (
                    <li key={file.id}>
                      <Link href={`/api/files/${file.id}`} target="_blank" className="block truncate text-sm text-[#1d6b3a] underline-offset-2 hover:underline">
                        {file.nome}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
