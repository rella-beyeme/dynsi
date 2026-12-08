// =====================================================================
// Reprise des fiches Solution au format de la revue du 2 décembre 2026.
// Même règle que la migration serveur 004_revue_fiche_solution.sql :
// - types de solution renommés en mots du métier ;
// - criticité déduite de l'ancien « niveau de dépendance » si elle est vide ;
// - « Alternatives connues » devient une solution de rechange « Analysée » ;
// - nouveaux statuts des solutions de rechange (les « Écartées » disparaissent) ;
// - « Reprise possible » vide → « À trancher ».
// Les champs retirés restent dans la donnée, ils ne sont plus affichés.
// =====================================================================
import type { DB } from "./types";

export const TYPE_MAP: Record<string, string> = {
  "Logiciel / progiciel": "Logiciel installé sur le poste",
  SaaS: "Application en ligne d'un fournisseur",
  "Développement interne": "Application développée par Dyneff",
  "Fichier Excel / Access critique": "Fichier Excel ou Access",
  IA: "Assistant IA",
  "Matériel métier": "Équipement avec son logiciel",
  "Service managé": "Service géré par un prestataire",
  "Plateforme / middleware": "Brique technique ou traitement automatique",
  Autre: "Je ne sais pas",
  "Brique technique (DSI)": "Brique technique ou traitement automatique",
  "No-code": "Application en ligne d'un fournisseur",
};
const DEP_TO_CRIT: Record<string, string> = { Forte: "Élevée", Moyenne: "Moyenne", Faible: "Faible" };
const ALT_MAP: Record<string, string> = { "À étudier": "Analysée", Retenue: "À prioriser" };

export function migrateSolution(f: Record<string, any>, description?: string): Record<string, any> {
  const o = { ...f };
  // « Description » rejoint « À quoi elle sert » (les deux faisaient doublon)
  const d = (description || "").trim();
  if (d && !String(o.businessPurpose || "").includes(d)) o.businessPurpose = o.businessPurpose ? `${o.businessPurpose}\n\n${d}` : d;
  // Une solution peut avoir plusieurs types : toujours une liste
  const types: string[] = Array.isArray(o.solutionType) ? o.solutionType : o.solutionType ? [o.solutionType] : [];
  if (types.length) o.solutionType = [...new Set(types.map((t) => TYPE_MAP[t] || t))];
  if (o.status === "En étude" || o.status === "En développement") o.status = "En projet";
  if (!o.criticality && DEP_TO_CRIT[o.dependency]) o.criticality = DEP_TO_CRIT[o.dependency];
  let alts = Array.isArray(o.alternatives) ? o.alternatives : [];
  alts = alts.filter((a: any) => a && a.status !== "Écartée").map((a: any) => (a.status && ALT_MAP[a.status] ? { ...a, status: ALT_MAP[a.status] } : a));
  if (typeof o.knownAlternatives === "string" && o.knownAlternatives.trim()) {
    alts = [...alts, { name: o.knownAlternatives.trim().slice(0, 200), status: "Analysée" }];
    delete o.knownAlternatives;
  }
  if (alts.length || Array.isArray(o.alternatives)) o.alternatives = alts;
  if (!o.takeover) o.takeover = "À trancher";
  return o;
}

/** Version 5 du stockage navigateur (démonstration) */
export function migrateDB(db: DB): DB {
  for (const e of Object.values(db.entities)) if (e.type === "application") (e.f = migrateSolution(e.f, e.description)), (e.description = undefined);
  for (const d of db.diagrams) if (d.published === undefined) d.published = true;
  db.version = 5;
  return db;
}
