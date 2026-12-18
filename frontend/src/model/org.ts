import REF from "./org-ref.json";

// =====================================================================
// Référentiels Dyneff repris de DynMap :
// - organigramme de novembre 2026 (direction > équipe) ;
// - organigramme juridique du 09/06/2026 (sociétés du groupe).
// Deux immatriculations restent vides (illisibles ou douteuses sur le
// document source) : Boissonnade SAS et France Habitat Tech SAS.
// =====================================================================

export const ORG: [string, string][] = [
  ["Direction générale", "Direction générale"],
  ["Dyneff Espagne", "Dyneff Espagne"],
  ["natGAS", "natGAS"],
  ["Commerce", "Direction Commerce"], ["Commerce", "CPA"], ["Commerce", "C2E"], ["Commerce", "Administration Garage"],
  ["Commerce – Détail", "Direction Détail"], ["Commerce – Détail", "Animation CT"], ["Commerce – Détail", "ADV Détail"],
  ["Commerce – Détail", "Agence de Bordeaux"], ["Commerce – Détail", "Agence de Bayonne"], ["Commerce – Détail", "Agence de Narbonne"],
  ["Commerce – Détail", "Agence de Perpignan"], ["Commerce – Détail", "Agence de Carcassonne"], ["Commerce – Détail", "Agence de Lyon"],
  ["Commerce – Détail", "Agence de Montpellier & Paris"], ["Commerce – Détail", "Agence de Marseille"], ["Commerce – Détail", "Agence de Toulouse"],
  ["Wholesale", "Direction Wholesale"], ["Wholesale", "Professionnels & Transporteurs"], ["Wholesale", "GMS & Revendeurs"], ["Wholesale", "Dispatch"],
  ["Marchés", "Marchés"],
  ["Retail – Stations-service", "Direction Retail"], ["Retail – Stations-service", "Stations autoroutières – Région Nord"],
  ["Retail – Stations-service", "Stations autoroutières – Région Sud"], ["Retail – Stations-service", "Stations routières"],
  ["Retail – Stations-service", "Développement commercial Retail"], ["Retail – Stations-service", "Support Retail"], ["Retail – Stations-service", "Cartes"],
  ["GazElec", "Direction GazElec"], ["GazElec", "Support GazElec"], ["GazElec", "Agence GazElec – Pôle Vente"],
  ["GazElec", "Agence GazElec – Pôle Ventes Partenaires"], ["GazElec", "Agence GazElec – Pôle Suivi Client"], ["GazElec", "Agence GazElec – Back Office"],
  ["Filiales de détail", "Direction Filiales de détail"], ["Filiales de détail", "ADV Filiales"], ["Filiales de détail", "Alegri"],
  ["Filiales de détail", "Aubac"], ["Filiales de détail", "Béziat"], ["Filiales de détail", "Combustibles de Cerdagne"],
  ["Filiales de détail", "Géraud-Tampier"], ["Filiales de détail", "Combustibles 31"], ["Filiales de détail", "Orceyre"],
  ["Filiales de détail", "TPDT"], ["Filiales de détail", "TFZ"], ["Filiales de détail", "Boissonnade"], ["Filiales de détail", "Plantier"],
  ["Filiales de détail", "Recoules"], ["Filiales de détail", "Rossignol"],
  ["Filiales CVC", "Direction Filiales CVC"], ["Filiales CVC", "Anéo"], ["Filiales CVC", "France Habitat EnR"],
  ["Filiales CVC", "Global Ethic Delta"], ["Filiales CVC", "Neel Fraisse"], ["Filiales CVC", "Jean & Barthes"],
  ["Achat", "Direction Achat"], ["Achat", "Achats énergies"], ["Achat", "Back Office Achat"], ["Achat", "Approvisionnements"], ["Achat", "Déclarations"],
  ["Services Support", "Direction Services Support"], ["Services Support", "Juridique"], ["Services Support", "Communication"],
  ["Services Support", "Marketing"], ["Services Support", "Web"], ["Services Support", "Ressources humaines"], ["Services Support", "Services généraux"],
  ["Business Development", "Business Development"],
  ["DSI", "Direction DSI"], ["DSI", "Développement (DSI)"], ["DSI", "Exploitation"], ["DSI", "Cellule Process & Méthode"], ["DSI", "Cellule Data"],
  ["Technique HSSE – RSE", "Direction Technique HSSE – RSE"], ["Technique HSSE – RSE", "HSSE – RSE"],
  ["Technique HSSE – RSE", "Technique – Back Office"], ["Technique HSSE – RSE", "Technique – Maintenance"],
  ["Direction financière", "Direction financière"], ["Direction financière", "Comptabilité"], ["Direction financière", "Stocks"],
  ["Direction financière", "Comptabilité bancaire"], ["Direction financière", "Trésorerie Corporate"], ["Direction financière", "Flux stations"],
  ["Direction financière", "Contrôle de gestion"], ["Direction financière", "Crédit clients"],
];

/** [nom, immatriculation, pays, % de détention, consolidation] */
export const COMPANIES: [string, string | null, string, number | null, string][] = [
  ["Dynergies SAS", "RCS 488 120 478", "France", null, "Holding"],
  ["Dyneff SAS", "RCS 305 800 997", "France", 100, "Intégration globale"],
  ["Dyneff Retail SAS", "RCS 483 456 349", "France", 100, "Intégration globale"],
  ["natGAS France SAS", "RCS 539 986 885", "France", 100, "Intégration globale"],
  ["Dyneff España", "CIF B-48-503-585", "Espagne", 100, "Intégration globale"],
  ["Dyneff Trading", "CIF B-55-023-303", "Espagne", 100, "Intégration globale"],
  ["DPPLN SAS", "RCS 392 587 259", "France", 100, "Intégration globale"],
  ["TP Distribution Sarl", "RCS 487 475 055", "France", 100, "Intégration globale"],
  ["Compagnie Parisienne des Asphaltes (CPA)", "RCS 789 034 915", "France", 100, "Intégration globale"],
  ["Kalandr SAS", "RCS 993 264 654", "France", 80, "Intégration globale"],
  ["Travaux Forestiers Zaplotny (TFZ)", "RCS 449 668 151", "France", 100, "Intégration globale"],
  ["Orceyre SAS", "RCS 493 415 095", "France", 100, "Intégration globale"],
  ["Aubac SAS", "RCS 388 955 130", "France", 100, "Intégration globale"],
  ["Boissonnade SAS", null, "France", 100, "Intégration globale"],
  ["ABC Carburants SAS", "RCS 453 346 009", "France", 100, "Intégration globale"],
  ["Combustibles de Cerdagne SAS", "RCS 833 442 304", "France", 100, "Intégration globale"],
  ["Géraud Tampier SAS", "RCS 593 536 941", "France", 100, "Intégration globale"],
  ["Rossignol SAS", "RCS 353 908 593", "France", 100, "Intégration globale"],
  ["Plantier SAS", "RCS 844 763 490", "France", 100, "Intégration globale"],
  ["David Recoules SAS", "RCS 323 931 535", "France", 100, "Intégration globale"],
  ["Alegri SAS", "RCS 429 004 554", "France", 100, "Intégration globale"],
  ["Combustibles 31 SAS", "RCS 478 283 625", "France", 100, "Intégration globale"],
  ["Aneo", "RCS 508 250 321", "France", 85, "Intégration globale"],
  ["Neel Fraisse", "RCS 434 865 291", "France", 100, "Intégration globale"],
  ["Global'Ethic Delta", null, "France", 100, "Intégration globale"],
  ["FJB SAS", null, "France", 60, "Intégration globale"],
  ["Jean & Barthes Entreprise", null, "France", 100, "Intégration globale"],
  ["France Habitat EnR SAS", "RCS 528 703 648", "France", 100, "Intégration globale"],
  ["France Habitat Tech SAS", null, "France", 100, "Intégration globale"],
  ["Dépôts Pétroliers de Fos", "RCS 637 180 886", "France", 9.67, "Mise en équivalence"],
  ["Stockages Pétroliers du Rhône (SPR)", "RCS 419 383 625", "France", 16.65, "Mise en équivalence"],
  ["EPPLN SAS", "RCS 533 727 004", "France", 50, "Mise en équivalence"],
  ["Bois Energie des Territoires (BETA)", "RCS 807 975 669", "France", 29.92, "Mise en équivalence"],
];

export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, "et")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);

export const dirId = (d: string) => `dir-${slug(d)}`;
export const teamId = (t: string) => `org-${slug(t)}`;
export const companyId = (c: string) => `ent-${slug(c)}`;

/** Acteurs de référence (directions, équipes, sociétés), sans dépendance au store. */
export function orgEntities(now: string) {
  const out: any[] = [];
  const dirs = [...new Set(ORG.map(([d]) => d))];
  for (const d of dirs) out.push({ id: dirId(d), type: "actor", name: d, f: { kind: "Direction" }, createdAt: now, updatedAt: now, source: "import" });
  for (const [d, t] of ORG) if (t !== d) out.push({ id: teamId(t), type: "actor", name: t, f: { kind: "Équipe", parent: dirId(d) }, createdAt: now, updatedAt: now, source: "import" });
  for (const [n, reg, country, pct, cons] of COMPANIES)
    out.push({ id: companyId(n), type: "actor", name: n, f: { kind: "Société du groupe", registration: reg || undefined, country, ownership: pct ?? undefined, consolidation: cons }, createdAt: now, updatedAt: now, source: "import" });
  return out;
}

// ---------------------------------------------------------------------
// Directions et départements (point 41, liste validée le 8 décembre) :
// même règle que le serveur (backend/src/orgfix.js), appliquée au jeu de démonstration.
// ---------------------------------------------------------------------
export const ORG_REF = REF as {
  version: number;
  source: string;
  directions: { id: string; name: string; head?: string; deputy?: string; departments: { id: string; name: string; parent?: string; head?: string; sub?: boolean; filiale?: boolean; company?: string }[] }[];
  merge: Record<string, { into: string; company: string | null }>;
};

export function applyOrgRef(entities: Record<string, any>, relations: { from: string; to: string }[]) {
  for (const d of ORG_REF.directions) {
    entities[d.id] = { ...(entities[d.id] || { id: d.id, type: "actor", source: "import" }), name: d.name, f: { ...(entities[d.id]?.f || {}), kind: "Direction", parent: undefined, sub: undefined, manager: entities[d.id]?.f?.manager || d.head, deputy: entities[d.id]?.f?.deputy || d.deputy } };
    // Version 3 : une sous-direction (Détail, Wholesale…) a ses équipes ; « parent » le dit, sinon c'est la direction
    for (const p of d.departments)
      entities[p.id] = { ...(entities[p.id] || { id: p.id, type: "actor", source: "import" }), name: p.name, f: { ...(entities[p.id]?.f || {}), kind: "Département", parent: p.parent || d.id, manager: entities[p.id]?.f?.manager || p.head, sub: p.sub || undefined, deputy: undefined, filiale: p.filiale || undefined, company: p.company ?? entities[p.id]?.f?.company } };
  }
  const map = ORG_REF.merge;
  for (const e of Object.values(entities)) {
    if (map[e.id]) continue;
    const companies = new Set<string>();
    for (const [k, v] of Object.entries(e.f || {})) {
      if (typeof v === "string" && map[v]) {
        if (map[v].company) companies.add(map[v].company!);
        e.f[k] = map[v].into;
      } else if (Array.isArray(v) && v.some((x) => typeof x === "string" && map[x])) {
        e.f[k] = [...new Set(v.map((x: any) => (typeof x === "string" && map[x] ? (map[x].company && companies.add(map[x].company!), map[x].into) : x)))];
      }
    }
    if (e.type === "application" && companies.size) e.f.userEntities = [...new Set([...(e.f.userEntities || []), ...companies])];
  }
  for (const r of relations) {
    if (map[r.from]) r.from = map[r.from].into;
    if (map[r.to]) r.to = map[r.to].into;
  }
  for (const k of Object.keys(map)) delete entities[k];
}

/** Rang dans l'organigramme de décembre 2026 (pour garder son ordre : CPA, C2E, Détail, Wholesale, Marchés…) */
const RANK = new Map<string, number>();
ORG_REF.directions.forEach((d, i) => {
  RANK.set(d.id, i * 100);
  d.departments.forEach((p, j) => RANK.set(p.id, i * 100 + j + 1));
});
/** Trie des services comme l'organigramme ; ceux ajoutés à la main viennent ensuite, par ordre alphabétique */
export const byOrgOrder = (a: { id: string; name: string }, b: { id: string; name: string }) =>
  (RANK.get(a.id) ?? 1e6) - (RANK.get(b.id) ?? 1e6) || a.name.localeCompare(b.name, "fr");

/**
 * Libellé d'un service selon l'organigramme (16 décembre) : une direction rattachée à une autre
 * (Ressources humaines sous les Services Support, Détail sous le Commerce) reste une « Direction » ;
 * sous une direction, un « Département » ; plus bas, une « Équipe ». Le mot « sous-direction » n'est pas employé.
 */
export function unitLabel(entities: Record<string, any>, e: { f: Record<string, any> }): string {
  if (e.f.kind === "Direction" || e.f.sub) return "Direction";
  if (e.f.filiale) return "Filiale";
  const p = e.f.parent ? entities[e.f.parent] : undefined;
  if (e.f.kind === "Département") return p && (p.f.kind === "Direction" || p.f.sub) ? "Département" : "Équipe";
  return e.f.kind || "";
}
