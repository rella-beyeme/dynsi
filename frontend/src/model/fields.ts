import type { DB, FieldDef } from "./types";
import { ORG_REF } from "./org";
import { PUBLIC_TYPE } from "./schema";

// =====================================================================
// Champs saisis d'une façon et rangés d'une autre (lot 1, 15 décembre).
// - « Qui l'utilise » (point 73) : directions, départements ET sociétés dans
//   une seule saisie ; les sociétés restent rangées dans « userEntities »,
//   comme avant, pour que les fiches déjà remplies ne changent pas.
// - « Sociétés titulaires du contrat » (point 43) : plusieurs sociétés ;
//   l'ancienne valeur unique est reprise à la lecture.
// - « Coût par société » (point 44) : le total devient le coût annuel estimé.
// =====================================================================

const isCompany = (db: DB, id: string) => db.entities[id]?.type === "actor" && db.entities[id]?.f.kind === "Société du groupe";

/** Sociétés titulaires : la liste, ou l'ancienne valeur unique */
export const contractCompanies = (f: Record<string, any>): string[] =>
  Array.isArray(f.contractEntities) && f.contractEntities.length ? f.contractEntities : f.contractEntity ? [f.contractEntity] : [];

/** Total du coût par société (0 si rien de saisi) */
export const splitTotal = (v: any): number => (Array.isArray(v) ? v.reduce((s, r) => s + (Number(r?.amount) || 0), 0) : 0);

/** Valeur affichée et saisie pour un champ */
export function fieldValue(f: Record<string, any>, d: FieldDef): any {
  if (d.key === "userServices" && d.kinds?.includes("Société du groupe")) return [...(f.userServices || []), ...(f.userEntities || []).filter((x: string) => !(f.userServices || []).includes(x))];
  if (d.key === "contractEntities") return contractCompanies(f);
  return f[d.key];
}

/** Ce qu'une saisie change dans la fiche */
export function fieldPatch(db: DB, d: FieldDef, v: any, cur: Record<string, any> = {}): Record<string, any> {
  // Point 101 : coût à l'acte, le coût annuel se calcule (prix × nombre par an)
  if (d.key === "unitPrice" || d.key === "yearlyVolume") {
    const next = { ...cur, [d.key]: v };
    const total = Math.round(Number(next.unitPrice || 0) * Number(next.yearlyVolume || 0));
    return { [d.key]: v, ...(total > 0 ? { annualEstimate: total } : {}) };
  }
  // Point 100 : plateforme publique, réponses pré-remplies quand elles sont vides
  if (d.key === "solutionType" && Array.isArray(v) && v.includes(PUBLIC_TYPE) && !(cur.solutionType || []).includes(PUBLIC_TYPE)) {
    const blank = (k: string) => cur[k] === undefined || cur[k] === null || cur[k] === "";
    return {
      solutionType: v,
      ...(blank("hosting") ? { hosting: "SaaS" } : {}),
      ...(blank("managedBy") ? { managedBy: "Personne chez Dyneff (outil fourni tel quel)" } : {}),
      ...(blank("vendorMonopoly") ? { vendorMonopoly: true } : {}),
      ...(blank("vendorRisk") ? { vendorRisk: "Faible" } : {}),
      ...(blank("noLicense") ? { noLicense: true } : {}),
      ...(blank("commitment") ? { commitment: "Sans engagement" } : {}),
    };
  }
  if (d.key === "userServices" && d.kinds?.includes("Société du groupe")) {
    const ids: string[] = Array.isArray(v) ? v : [];
    // Filiales sous leur direction (16 décembre) : cocher une filiale ajoute d'office sa société du groupe,
    // la décocher retire la société qu'elle avait ajoutée (sauf si une autre filiale cochée la porte aussi)
    const companyOf = (x: string) => (db.entities[x]?.f.filiale ? db.entities[x]?.f.company : undefined);
    const services = ids.filter((x) => !isCompany(db, x));
    const keep = new Set(services.map(companyOf).filter(Boolean) as string[]);
    const dropped = new Set(((cur.userServices || []) as string[]).filter((x) => !services.includes(x)).map(companyOf).filter((c) => c && !keep.has(c)) as string[]);
    const companies = [...new Set([...ids.filter((x) => isCompany(db, x) && !dropped.has(x)), ...keep])];
    return { userServices: services, userEntities: companies };
  }
  // Point 116 : « Qui a acheté » renseigne « Qui en répond » quand il est vide (la DSI, ou la direction qui l'utilise)
  if (d.key === "purchasedBy") {
    const out: Record<string, any> = { purchasedBy: v || undefined };
    if (!cur?.ownerService) {
      if (v === "La DSI" && db.entities["dir-dsi"]) out.ownerService = "dir-dsi";
      if (v === "La direction qui l'utilise") {
        const mine = (cur?.userServices || []).find((x: string) => db.entities[x]?.type === "actor" && db.entities[x]?.f.kind !== "Société du groupe");
        if (mine) out.ownerService = mine;
      }
    }
    return out;
  }
  if (d.key === "contractEntities") return { contractEntities: Array.isArray(v) && v.length ? v : undefined, contractEntity: undefined };
  if (d.key === "costSplit") {
    const rows = (Array.isArray(v) ? v : []).filter((r: any) => r && r.entity);
    const total = splitTotal(rows);
    return { costSplit: rows.length ? rows : undefined, ...(total > 0 ? { annualEstimate: total } : {}) };
  }
  return { [d.key]: v };
}

/** Directions hors siège : les filiales et l'international (organigramme de décembre 2026) */
export const NON_SIEGE = ["Dyneff Espagne", "natGAS", "Filiales de détail", "Filiales CVC"];

/** « Dyneff siège » : les directions du siège, sans les filiales (l'inverse de la société Dyneff SAS, qui coche tout le monde) */
export function siegeDirections(db: DB): string[] {
  return Object.values(db.entities)
    .filter((e) => e.type === "actor" && e.f.kind === "Direction" && !e.f.parent && !e.f.archived && !NON_SIEGE.includes(e.name))
    .map((e) => e.id);
}

/** Groupes pour « tout cocher » (point 46) : Dyneff siège (si on peut choisir des directions), réseaux, filiales par direction, puis toutes les sociétés */
export function companyGroups(db: DB, withDirections = false): { label: string; ids: string[]; siege?: boolean; count?: number }[] {
  const exists = (id: string) => db.entities[id] && !db.entities[id].f.archived;
  // Filiales sous leur direction (16 décembre) : « Filiales de détail » coche les filiales et leurs sociétés
  const byDir = new Map<string, string[]>();
  for (const e of Object.values(db.entities)) {
    if (e.type !== "actor" || !e.f.filiale || e.f.archived) continue;
    let dir = e.f.parent;
    for (let i = 0; dir && db.entities[dir] && db.entities[dir].f.kind !== "Direction" && i < 6; i++) dir = db.entities[dir].f.parent;
    if (!dir) continue;
    byDir.set(dir, [...(byDir.get(dir) || []), e.id, ...(e.f.company && exists(e.f.company) ? [e.f.company] : [])]);
  }
  // Une base sans filiales rangées (avant la version 4) : les sociétés, comme avant
  if (!byDir.size)
    for (const m of Object.values(ORG_REF.merge)) {
      if (!m.company || !exists(m.company)) continue;
      byDir.set(m.into, [...(byDir.get(m.into) || []), m.company]);
    }
  // Point 88 : les réseaux commerciaux (organigramme de décembre 2026), chacun avec sa direction et sa société
  const RESEAUX: [string, string, string][] = [
    ["Réseau Détail", "dir-commerce-detail", "ent-dyneff-sas"],
    ["Réseau Retail (stations-service)", "dir-retail-stations-service", "ent-dyneff-retail-sas"],
    ["Réseau Wholesale", "dir-wholesale", "ent-dyneff-sas"],
  ];
  const siege = withDirections ? siegeDirections(db) : [];
  const out: { label: string; ids: string[]; siege?: boolean; count?: number }[] = [
    ...(siege.length ? [{ label: "Dyneff siège", ids: siege, siege: true }] : []),
    ...RESEAUX.map(([label, dir, co]) => ({ label, ids: [dir, co].filter(exists) })).filter((g) => g.ids.length === 2),
    ...[...byDir.entries()].map(([dir, ids]) => {
      // Sans choix de directions (ex. sociétés titulaires du contrat), seulement les sociétés
      const list = [...new Set(ids)].filter((x) => withDirections || db.entities[x]?.f.kind === "Société du groupe");
      const filiales = list.filter((x) => db.entities[x]?.f.filiale).length;
      return { label: db.entities[dir]?.name || dir, ids: list, count: filiales || list.length };
    }),
  ];
  const all = Object.values(db.entities)
    .filter((e) => e.type === "actor" && e.f.kind === "Société du groupe" && !e.f.archived && e.f.consolidation !== "Mise en équivalence")
    .map((e) => e.id);
  if (all.length) out.push({ label: "Toutes les sociétés", ids: all });
  return out.filter((g) => g.ids.length);
}
