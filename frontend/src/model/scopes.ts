// =====================================================================
// Périmètres des déclarants : même règle que backend/src/scopes.js.
// Le serveur applique les droits ; ce fichier sert à l'affichage (menus,
// boutons, écran d'administration).
// =====================================================================
import type { EntityType } from "./types";

export type ScopeKey = "solutions" | "flux" | "usages" | "cartographie" | "studio" | "couts" | "conformite" | "risques" | "fournisseurs" | "infra" | "parc" | "arrivees";
export type Level = "read" | "write";
export type Scopes = Partial<Record<ScopeKey, Level>>;

/**
 * Droits par page (point 16) : les rubriques du menu de l'application.
 * readOnly : vue calculée ou tenue par la DSI, seulement « Aucun » ou « Consulter ».
 */
export const SCOPE_DEFS: { key: ScopeKey; label: string; group: string; read: string; write: string; readOnly?: boolean; note?: string }[] = [
  { key: "solutions", group: "Cartographier", label: "Référentiel SI", read: "Consulter les fiches des solutions", write: "Déclarer et compléter les fiches (relues par la DSI)", note: "fiches solutions" },
  { key: "flux", group: "Cartographier", label: "Bases de données", read: "Consulter les bases de données", write: "Ajouter et modifier les bases de données" },
  { key: "usages", group: "Cartographier", label: "Qui utilise quoi ?", read: "Le tableau des directions et de leurs outils", write: "", readOnly: true },
  { key: "cartographie", group: "Cartographier", label: "Cartographie", read: "Les cartes : liens, impact, dépendances", write: "", readOnly: true, note: "liens entre solutions" },
  { key: "studio", group: "Cartographier", label: "Schémas", read: "Voir les schémas partagés avec soi", write: "Dessiner des schémas et les partager" },
  { key: "couts", group: "Piloter", label: "Coûts & dépendances", read: "Coûts des solutions de sa direction", write: "", readOnly: true },
  { key: "conformite", group: "Piloter", label: "Conformité NIS 2", read: "Exigences et évaluations, onglet Conformité des fiches", write: "", readOnly: true },
  { key: "risques", group: "Piloter", label: "Risques", read: "Registre des risques", write: "", readOnly: true },
  { key: "fournisseurs", group: "Piloter", label: "Fournisseurs", read: "Fiches fournisseurs", write: "Ajouter et modifier les fournisseurs", note: "contrats" },
  { key: "infra", group: "Infrastructure", label: "Capacité des serveurs", read: "Serveurs, VM et leur capacité", write: "Serveurs, VM, capacité, garanties, sites" },
  { key: "parc", group: "Infrastructure", label: "Parc & PRA", read: "Parc matériel, besoins PRA", write: "Matériel, PC cyber, besoins PRA des sites" },
  { key: "arrivees", group: "Infrastructure", label: "Arrivées", read: "Arrivées et profils de poste", write: "Profils de poste, arrivées, remise de matériel" },
];
export const SCOPE_GROUPS = ["Cartographier", "Piloter", "Infrastructure"];

export const PRESETS: { key: string; label: string; scopes: Scopes }[] = [
  { key: "referent", label: "Référent métier", scopes: { solutions: "write" } },
  { key: "infra", label: "Équipe infra", scopes: { solutions: "write", usages: "read", cartographie: "read", studio: "read", infra: "write", parc: "write" } },
  { key: "dev", label: "Équipe développement", scopes: { solutions: "write", usages: "read", cartographie: "read", studio: "write", flux: "write", infra: "read" } },
  { key: "support", label: "Support / arrivées", scopes: { solutions: "write", arrivees: "write", parc: "read" } },
  { key: "manager", label: "Manager", scopes: { solutions: "write", usages: "read", cartographie: "read", studio: "read", conformite: "read", risques: "read" } },
];

const READ: Record<ScopeKey, EntityType[]> = {
  solutions: ["application"],
  flux: ["data"],
  usages: [],
  cartographie: ["data", "infra", "vendor"],
  studio: [],
  couts: [],
  conformite: [],
  risques: ["risk"],
  fournisseurs: ["vendor"],
  infra: ["infra"],
  parc: ["device"],
  arrivees: ["profile", "arrival", "device"],
};
const WRITE: Record<ScopeKey, EntityType[]> = {
  solutions: ["application"],
  flux: ["data"],
  usages: [],
  cartographie: [],
  studio: [],
  couts: [],
  conformite: [],
  risques: [],
  fournisseurs: ["vendor"],
  infra: ["infra", "site"],
  parc: ["device", "site"],
  arrivees: ["profile", "arrival", "device"],
};
const ALWAYS: EntityType[] = ["application", "actor", "site"];
const RANK = { read: 1, write: 2 };

export const has = (s: Scopes | undefined, k: ScopeKey, lvl: Level = "read") => !!s?.[k] && RANK[s[k]!] >= RANK[lvl];

/** Anciennes clés (avant le 8 décembre) reprises dans les nouvelles, comme le serveur */
export function expandLegacy(s: Record<string, any> | undefined): Scopes {
  const o: Record<string, any> = { ...(s || {}) };
  if (o.pilotage) {
    o.conformite ||= "read";
    o.risques ||= "read";
    delete o.pilotage;
  }
  if (o.cartographie) {
    o.usages ||= "read";
    o.studio ||= o.cartographie;
    if (o.cartographie === "write") o.cartographie = "read";
  }
  return o as Scopes;
}

export function mergeScopes(...list: (Scopes | undefined)[]): Scopes {
  const out: Scopes = {};
  for (const s of list) for (const [k, v] of Object.entries(expandLegacy(s)) as [ScopeKey, Level][]) if (v && (!out[k] || RANK[v] > RANK[out[k]!])) out[k] = v;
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
  const m = mergeScopes(s.solutions ? {} : { solutions: "write" }, s);
  return SCOPE_DEFS.map((d) => `${d.key}:${m[d.key] || ""}`).join("|");
};
export const presetOf = (s: Scopes) => PRESETS.find((p) => sig(p.scopes) === sig(s));

export const scopesText = (s: Scopes) =>
  SCOPE_DEFS.filter((d) => s[d.key])
    .map((d) => `${d.label}${s[d.key] === "write" ? "" : " (lecture)"}`)
    .join(" · ");
