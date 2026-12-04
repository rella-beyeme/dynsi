// =====================================================================
// Périmètres des déclarants : même règle que backend/src/scopes.js.
// Le serveur applique les droits ; ce fichier sert à l'affichage (menus,
// boutons, écran d'administration).
// =====================================================================
import type { EntityType } from "./types";

export type ScopeKey = "solutions" | "cartographie" | "flux" | "infra" | "parc" | "arrivees";
export type Level = "read" | "write";
export type Scopes = Partial<Record<ScopeKey, Level>>;

export const SCOPE_DEFS: { key: ScopeKey; label: string; read: string; write: string }[] = [
  { key: "solutions", label: "Solutions", read: "Référentiel des solutions", write: "Déclarer et compléter les fiches (relues par la DSI)" },
  { key: "cartographie", label: "Cartographie", read: "Cartographie, « Qui utilise quoi ? », Studio en lecture", write: "Dessiner dans le Studio (brouillons, publication)" },
  { key: "flux", label: "Flux et interfaces", read: "Flux et données échangées", write: "Ajouter et modifier flux, données, liens « dépend de » et « hébergé sur »" },
  { key: "infra", label: "Infrastructure", read: "Capacité des serveurs, serveurs et VM", write: "Serveurs, VM, capacité, garanties, sites" },
  { key: "parc", label: "Parc & PRA", read: "Parc matériel, besoins PRA", write: "Matériel, PC cyber, besoins PRA des sites" },
  { key: "arrivees", label: "Arrivées", read: "Arrivées et profils de poste", write: "Profils de poste, arrivées, remise de matériel" },
];

export const PRESETS: { key: string; label: string; scopes: Scopes }[] = [
  { key: "referent", label: "Référent métier", scopes: { solutions: "write" } },
  { key: "infra", label: "Équipe infra", scopes: { solutions: "write", cartographie: "read", infra: "write", parc: "write" } },
  { key: "dev", label: "Équipe développement", scopes: { solutions: "write", cartographie: "write", flux: "write", infra: "read" } },
  { key: "support", label: "Support / arrivées", scopes: { solutions: "write", arrivees: "write", parc: "read" } },
];

const READ: Record<ScopeKey, EntityType[]> = {
  solutions: ["application"],
  cartographie: ["process", "data", "flow", "infra", "vendor"],
  flux: ["flow", "data"],
  infra: ["infra"],
  parc: ["device"],
  arrivees: ["profile", "arrival", "device"],
};
const WRITE: Record<ScopeKey, EntityType[]> = {
  solutions: ["application"],
  cartographie: [],
  flux: ["flow", "data"],
  infra: ["infra", "site"],
  parc: ["device", "site"],
  arrivees: ["profile", "arrival", "device"],
};
const ALWAYS: EntityType[] = ["application", "actor", "site"];
const RANK = { read: 1, write: 2 };

export const has = (s: Scopes | undefined, k: ScopeKey, lvl: Level = "read") => !!s?.[k] && RANK[s[k]!] >= RANK[lvl];

export function mergeScopes(...list: (Scopes | undefined)[]): Scopes {
  const out: Scopes = {};
  for (const s of list) for (const [k, v] of Object.entries(s || {}) as [ScopeKey, Level][]) if (v && (!out[k] || RANK[v] > RANK[out[k]!])) out[k] = v;
  return out;
}

export function readable(s: Scopes): Set<EntityType> {
  const t = new Set<EntityType>(ALWAYS);
  for (const d of SCOPE_DEFS) if (has(s, d.key)) READ[d.key].forEach((x) => t.add(x));
  return t;
}
export function writable(s: Scopes): Set<EntityType> {
  const t = new Set<EntityType>();
  for (const d of SCOPE_DEFS) if (has(s, d.key, "write")) WRITE[d.key].forEach((x) => t.add(x));
  return t;
}

/** Modèle qui correspond exactement à ces périmètres, s'il y en a un */
/** Modèle correspondant à ces périmètres (l'ordre des clés, changé par la base, ne compte pas) */
const sig = (s: Scopes) => {
  const m = mergeScopes({ solutions: "write" }, s);
  return SCOPE_DEFS.map((d) => `${d.key}:${m[d.key] || ""}`).join("|");
};
export const presetOf = (s: Scopes) => PRESETS.find((p) => sig(p.scopes) === sig(s));

export const scopesText = (s: Scopes) =>
  SCOPE_DEFS.filter((d) => s[d.key])
    .map((d) => `${d.label}${s[d.key] === "write" ? "" : " (lecture)"}`)
    .join(" · ");
