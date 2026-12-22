import { redirect } from "next/navigation";
import { PersonePanel } from "@/components/PersonePanel";
import { currentUser } from "@/lib/auth";
import { listPersone } from "@/lib/persone";

export const dynamic = "force-dynamic";

export default async function PersonePage() {
  const user = await currentUser();
  if (user?.ruolo !== "admin") redirect("/");
  return (
    <main>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight">Persone e ruoli</h1>
        <p className="text-sm text-[#5c564c]">
          L’admin vede e modifica tutto. L’operatore consulta solo le società che abiliti qui e può scrivere soltanto note e interventi.
        </p>
      </div>
      <PersonePanel persone={await listPersone()} mioId={user.id} />
    </main>
  );
}
