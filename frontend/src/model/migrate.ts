// =====================================================================
// Reprise des fiches Solution au format de la revue du 2 décembre 2026.
// Même règle que la migration serveur 004_revue_fiche_solution.sql :
// - types de solution renommés en mots du métier ;
// - criticité déduite de l'ancien « niveau de dépendance » si elle est vide ;
// - « Alternatives connues » devient une solution de repli « Analysée » ;
// - nouveaux statuts des solutions de repli (les « Écartées » disparaissent) ;
// - « Reprise possible » vide → « À trancher ».
// Les champs retirés restent dans la donnée, ils ne sont plus affichés.
// =====================================================================
import type { DB } from "./types";
import { ORG_REF, applyOrgRef } from "./org";
import { atlasModelDiagrams } from "./atlasModels";
import { DEMO } from "../api";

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
  db.version = 5;
  return migrateSchemas(db);
}

/** Démonstration : personnes de la version de test, par identifiant de l'ancienne démo */
const DEMO_OWNER: Record<string, string> = { "demo.admin": "Rémi (Méthodes & Process)", "demo.editor": "Raphaël (DSI)", "demo.business": "Contributeur Qualité", "demo.declarant": "Référent GazElec (déclarant)" };
/**
 * Lot 3 (point 64) : les schémas publiés redeviennent privés à leur auteur,
 * avec un type (applicatif par défaut). Sans effet sur un schéma déjà repris.
 */
export function migrateSchemas(db: DB): DB {
  // Organigramme (point 41, version 3 du 16 décembre) : appliqué une fois par version, comme sur le serveur
  if (((db as any).orgRef || 0) < ORG_REF.version) {
    applyOrgRef(db.entities, db.relations);
    (db as any).orgRef = ORG_REF.version;
    // Version de test : le suivi des entretiens au 16 décembre (tableau de Rémi, complété des réunions tenues)
    const iv: Record<string, Record<string, any>> = {
      "dir-gazelec": { planned: true, done: true },
      "org-ressources-humaines": { planned: true, date: "semaine du 14/12" },
      "dir-services-support": { planned: true, date: "semaine du 14/12", done: true },
      "dir-filiales-de-detail": { planned: true, date: "14/12", done: true },
      "dir-commerce": { planned: true, date: "16/12", done: true, note: "À reprendre après la correction de l'organigramme" },
      "dir-filiales-cvc": { planned: true, date: "16/12", done: true },
      "dir-direction-financiere": { note: "Partiel : fiche Esker remplie avec P-C. Larroque" },
      "org-developpement-dsi": { planned: true, done: true },
      "org-cellule-data": { planned: true, done: true },
      "org-exploitation": { planned: true, date: "cette semaine" },
    };
    if (DEMO) for (const [id, v] of Object.entries(iv)) if (db.entities[id] && !db.entities[id].f.interview) db.entities[id].f.interview = v;
  }
  // Version de test (17 décembre) : les plans types agence et station-service de l'équipe Infrastructure
  if (DEMO && !(db as any).atlasModels) {
    (db as any).atlasModels = 1;
    const now = new Date().toISOString();
    const site = (id: string, name: string, f: Record<string, any>) => {
      if (!db.entities[id]) db.entities[id] = { id, type: "site", name, f, createdAt: now, updatedAt: now, source: "manuel" } as any;
    };
    site("site-siege", "Siège – Montpellier", { kind: "Siège", city: "Montpellier", country: "France" });
    site("site-stations", "Réseau stations-service (modèle)", { kind: "Station-service", country: "France" });
    site("site-agences", "Réseau agences (modèle)", { kind: "Agence", country: "France" });
    for (const d of atlasModelDiagrams(DEMO_OWNER["demo.admin"], now)) if (!db.diagrams.some((x) => x.id === d.id)) db.diagrams.push(d);
  }
  for (const d of db.diagrams) {
    if (d.kind) continue;
    d.kind = "applicatif";
    d.published = false;
    d.owner = DEMO_OWNER[d.owner || ""] || d.owner || DEMO_OWNER["demo.admin"];
    d.shares = d.shares || [];
  }
  return db;
}
