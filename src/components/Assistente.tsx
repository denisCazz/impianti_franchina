"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Button and chat come from the shared assistant service.
export function Assistente({ url }: { url: string }) {
  const router = useRouter();
  useEffect(() => {
    // The forms of the plant keep the values they were opened with, so an open card that changed
    // must reload from scratch (default of the widget). Everything else refreshes in place.
    const onChange = (event: Event) => {
      if ((event as CustomEvent<{ paginaAperta: boolean }>).detail.paginaAperta) return;
      event.preventDefault();
      router.refresh();
    };
    window.addEventListener("assistente:modifiche", onChange);
    return () => window.removeEventListener("assistente:modifiche", onChange);
  }, [router]);
  useEffect(() => {
    const id = "assistente-widget";
    if (document.getElementById(id)) return;
    const script = document.createElement("script");
    script.id = id;
    script.src = `${url.replace(/\/+$/, "")}/widget.js`;
    script.dataset.token = "/api/assistente/token";
    script.dataset.colore = "#134828";
    document.head.append(script);
  }, [url]);
  return null;
}
