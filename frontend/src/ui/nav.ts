import { useEffect, useState } from "react";

export type Page = "accueil" | "referentiel" | "usages" | "carto" | "direction" | "studio" | "couts" | "conformite" | "risques" | "fournisseurs" | "decouverte" | "capacite" | "parc" | "arrivees" | "journal" | "parametres";

export interface Route {
  page: Page;
  params: Record<string, string>;
}

function parse(): Route {
  const h = (typeof location !== "undefined" ? location.hash : "").replace(/^#\/?/, "");
  const [p, q] = h.split("?");
  const params = Object.fromEntries(new URLSearchParams(q || ""));
  return { page: ((p as Page) || "accueil") as Page, params };
}

export function go(page: Page, params: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "") as [string, string][]).toString();
  location.hash = `#/${page}${q ? "?" + q : ""}`;
}

export function useRoute(): Route {
  const [r, setR] = useState(parse());
  useEffect(() => {
    const h = () => setR(parse());
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return r;
}
