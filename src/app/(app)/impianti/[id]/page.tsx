import Link from "next/link";
import { notFound } from "next/navigation";
import { ImpiantoDetail } from "@/components/ImpiantoDetail";
import { homeHref, parseFiltri, type SearchParams } from "@/lib/filters";
import { isR2Configured } from "@/lib/r2";
import { getImpianto, listDocumenti, listFatture, listInterventi } from "@/lib/impianti";

export const dynamic = "force-dynamic";

export default async function ImpiantoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const back = homeHref(parseFiltri(await searchParams));
  const impiantoId = Number(id);
  if (!impiantoId) notFound();
  const impianto = await getImpianto(impiantoId);
  if (!impianto) notFound();
  const [interventi, documenti, fatture] = await Promise.all([
    listInterventi(impiantoId),
    listDocumenti(impiantoId),
    listFatture(impiantoId),
  ]);

  return (
    <main>
      <Link href={back} className="text-sm font-medium text-[#1d6b3a]">
        ← Tutti gli impianti
      </Link>
      <div className="mt-4">
        <ImpiantoDetail
          impianto={impianto}
          interventi={interventi}
          documenti={documenti}
          fatture={fatture}
          r2Active={isR2Configured()}
        />
      </div>
    </main>
  );
}
