import Link from "next/link";
import { redirect } from "next/navigation";
import { Assistente } from "@/components/Assistente";
import { logoutAction } from "@/lib/actions";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-[#d9d0bf] bg-[#134828] text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/" className="flex items-center gap-3">
            <img src="/logo-franchina.png" alt="" className="h-10 w-10 rounded-xl bg-white object-contain" />
            <span>
              <span className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-100">Franchina</span>
              <span className="block text-base font-semibold leading-tight">Impianti aziendali</span>
            </span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            {user.ruolo === "admin" && (
              <Link href="/persone" className="rounded-lg px-3 py-1.5 font-medium hover:bg-white/10">Persone</Link>
            )}
            <span className="hidden text-emerald-100 sm:inline">{user.nome}</span>
            <form action={logoutAction}>
              <button className="rounded-lg border border-white/20 px-3 py-1.5 text-sm hover:bg-white/10">Esci</button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 pt-6 pb-28">{children}</div>
      {user.ruolo === "admin" && process.env.ASSISTENTE_URL && process.env.ASSISTENTE_TOKEN && <Assistente url={process.env.ASSISTENTE_URL} />}
    </div>
  );
}
