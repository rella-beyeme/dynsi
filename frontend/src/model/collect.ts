import type { DB, Entity } from "./types";
import { essentials, solutionDirections } from "./solution";
import { directions } from "./usage";

// =====================================================================
// Suivi de la collecte (lot 2) : classement métier / IT du référentiel
// (point 50), file « À compléter par la DSI » (point 81) et bilan par
// direction (point 82).
// =====================================================================

const IT_DOMAINS = ["Socle IT", "Sécurité"];
const IT_TYPES = ["Brique technique ou traitement automatique"];

/** Onglet du référentiel : la valeur choisie par la DSI, sinon déduite du domaine et du type */
export function itScopeOf(e: Entity): "Solution métier" | "Outil IT (DSI)" {
  if (e.f.itScope === "Outil IT (DSI)" || e.f.itScope === "Solution métier") return e.f.itScope;
  const types: string[] = Array.isArray(e.f.solutionType) ? e.f.solutionType : e.f.solutionType ? [e.f.solutionType] : [];
  return IT_DOMAINS.includes(e.f.domain) || types.some((t) => IT_TYPES.includes(t)) ? "Outil IT (DSI)" : "Solution métier";
}

const unknown = (v: any) => v === undefined || v === null || v === "" || v === "Je ne sais pas" || (Array.isArray(v) && !v.length);

/** Fiche issue de la collecte (déclarée ou pré-remplie à confirmer) */
export const fromCollect = (e: Entity) => e.type === "application" && !!e.f.declaredBy && e.f.status !== "Décommissionnée";

/** Ce qui reste à la DSI sur une fiche de la collecte : hébergement, sécurité, PRA */
export function dsiToDo(e: Entity): string[] {
  if (!fromCollect(e)) return [];
  const out: string[] = [];
  if (unknown(e.f.hosting)) out.push("hébergement");
  if (unknown(e.f.auth)) out.push("sécurité");
  if (unknown(e.f.praExists) && unknown(e.f.pra)) out.push("PRA");
  // Point 116 : achetée par la DSI (ou on ne sait pas) et sans coût : à elle de le compléter
  if (["La DSI", "Je ne sais pas"].includes(e.f.purchasedBy) && unknown(e.f.annualEstimate) && !(e.f.costSplit || []).length) out.push("coût");
  return out;
}

export interface CollectRow {
  id: string;
  name: string;
  total: number;
  essentialsOk: number;
  toValidate: number;
  dsiToDo: number;
}

/** Bilan par direction : une fiche compte dans chaque direction qui l'utilise ou la possède */
export function collectReport(db: DB): { rows: CollectRow[]; all: CollectRow } {
  const apps = Object.values(db.entities).filter(fromCollect);
  const empty = (id: string, name: string): CollectRow => ({ id, name, total: 0, essentialsOk: 0, toValidate: 0, dsiToDo: 0 });
  const add = (r: CollectRow, e: Entity) => {
    r.total++;
    if (essentials(e.f, e.name).ok) r.essentialsOk++;
    if (e.f.validation === "À valider") r.toValidate++;
    if (dsiToDo(e).length) r.dsiToDo++;
  };
  const rows = new Map<string, CollectRow>(directions(db).map((d) => [d.id, empty(d.id, d.name)]));
  const whole = empty("__all", "Toute l'entreprise");
  const none = empty("__none", "Sans direction renseignée");
  const all = empty("__total", "Ensemble de la collecte");
  for (const e of apps) {
    add(all, e);
    if (e.f.allCompany) add(whole, e);
    const dirs = solutionDirections(db, e);
    if (!dirs.length && !e.f.allCompany) add(none, e);
    for (const d of dirs) {
      if (!rows.has(d)) rows.set(d, empty(d, db.entities[d]?.name || d));
      add(rows.get(d)!, e);
    }
  }
  return { rows: [...rows.values(), whole, none].filter((r) => r.total > 0), all };
}

export const pct = (n: number, d: number) => (d ? Math.round((100 * n) / d) : 0);
