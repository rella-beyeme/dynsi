import type { DB, Diagram, DiagramAccess, DiagramShare } from "./types";
import type { Scopes } from "./scopes";

// =====================================================================
// Schémas privés et partage (lot 3) : règles côté navigateur. Le serveur
// applique les mêmes et n'envoie que les schémas accessibles ; la version
// de démonstration (données dans le navigateur) les applique ici.
// =====================================================================

export const KIND_LABEL = { applicatif: "Schéma applicatif", infrastructure: "Schéma d'infrastructure" } as const;
export const KIND_ICON = { applicatif: "Workflow", infrastructure: "Network" } as const;
export const LEVEL_LABEL = { read: "Consulter", write: "Modifier" } as const;

type Role = "superadmin" | "admin" | "editor" | "business" | "declarant" | "guest";
const RANK: Record<Role, number> = { superadmin: 5, admin: 4, editor: 3, business: 2, declarant: 1, guest: 0 };
const lvl = (s: Scopes, k: string) => ({ read: 1, write: 2 } as Record<string, number>)[(s as any)?.[k]] || 0;

export const seesStudio = (role: Role, sc: Scopes) => RANK[role] >= RANK.business || (role === "declarant" && (lvl(sc, "studio") >= 1 || lvl(sc, "cartographie") >= 1));
export const drawsStudio = (role: Role, sc: Scopes) => RANK[role] >= RANK.business || (role === "declarant" && lvl(sc, "studio") >= 2);
/** Accès à la page Infrastructure (point 68) */
export const seesInfra = (role: Role, sc: Scopes) => RANK[role] >= RANK.editor || (role === "declarant" && lvl(sc, "infra") >= 1);

/** Une unité et ses parents (département → direction) */
export function unitChain(db: DB, unit?: string): string[] {
  const out: string[] = [];
  let id = unit;
  for (let i = 0; id && i < 8; i++) {
    out.push(id);
    id = db.entities[id]?.f.parent;
  }
  return out;
}

/** Droit d'une personne sur un schéma (démonstration ; le serveur fait le même calcul) */
export function localAccess(db: DB, d: Diagram, me: string, unit: string | undefined, role: Role, sc: Scopes): DiagramAccess | undefined {
  if (!seesStudio(role, sc)) return undefined;
  let level: DiagramAccess | undefined = d.owner === me ? "owner" : undefined;
  if (!level) {
    const units = unitChain(db, unit);
    const hit = (d.shares || []).filter((s) => s.kind === "everyone" || (s.kind === "user" && s.principal === me) || (s.kind === "unit" && units.includes(s.principal)));
    level = hit.some((s) => s.level === "write") ? "write" : hit.length ? "read" : undefined;
  }
  if (!level) return undefined;
  if ((d.kind || "applicatif") === "infrastructure" && !seesInfra(role, sc)) return undefined;
  if (level === "write" && !drawsStudio(role, sc)) return "read";
  return level;
}

export const canEditDiagram = (a?: DiagramAccess) => a === "owner" || a === "write";

export function shareSummary(shares: DiagramShare[] = []): string {
  if (!shares.length) return "Privé : vous seul le voyez";
  if (shares.some((s) => s.kind === "everyone")) return "Partagé avec tout le monde";
  return `Partagé avec ${shares.length} destinataire${shares.length > 1 ? "s" : ""}`;
}
