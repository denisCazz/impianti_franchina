import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Impianti aziendali · Franchina",
  description: "Registro impianti, scadenze, note e documenti delle aziende Franchina.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
