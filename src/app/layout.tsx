import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  title: "Impianti aziendali · Franchina",
  description: "Registro impianti, scadenze, note e documenti delle aziende Franchina.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body className="min-h-screen antialiased">{children}</body>
      <Script
        src="https://umami.bitora.it/script.js"
        data-website-id="5442e002-5cb7-4310-8384-3e7c60119132"
        data-domains="impiantifranchina.bitora.it"
        data-exclude-search="true"
        strategy="afterInteractive"
      />
    </html>
  );
}
