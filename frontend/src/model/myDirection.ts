// =====================================================================
// La direction du déclarant, la même partout (accueil et référentiel) :
// celle fixée par l'administrateur, sinon celle qu'il a choisie sur son
// accueil, sinon celle des fiches qu'il a déjà déclarées ou relues.
// =====================================================================

import type { DB } from "./types";
import { directionOf, solutionDirections } from "./solution";

export const DIR_KEY = "dynmapsi.maDirection";

export const readDir = (): string => {
  try {
    return localStorage.getItem(DIR_KEY) || "";
  } catch {
    return "";
  }
};

export function guessDirection(db: DB, username: string): string {
  for (const a of Object.values(db.entities)) {
    if (a.type !== "application" || a.f.status === "Décommissionnée") continue;
    if (a.f.declaredBy !== username && !(a.f.reviewBy === username && a.f.review)) continue;
    const d = solutionDirections(db, a)[0];
    if (d) return d;
  }
  return "";
}

export function myDirection(db: DB, username: string, orgUnit?: string): string {
  const fixed = orgUnit ? directionOf(db, orgUnit)?.id : undefined;
  const v = fixed || readDir() || guessDirection(db, username);
  return v && db.entities[v] ? v : "";
}
