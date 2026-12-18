// =====================================================================
// « Qui utilise quoi » : usage des solutions par direction.
// Direct  = la direction (ou une de ses équipes) est propriétaire ou utilisatrice.
// Indirect = la direction n'utilise pas l'outil, mais un outil qu'elle utilise
//            en dépend (flux, dépendance, hébergement) : si l'outil s'arrête,
//            elle est touchée quand même. Ex. Gescom → Anael → Comptabilité.
// =====================================================================
import type { DB, Entity } from "./types";
import { ORG_REF, byOrgOrder } from "./org";
import { computeImpact } from "./graph";
import { directionOf } from "./solution";

export interface DirectUse {
  owner: boolean;
  /** acteurs (la direction ou ses équipes) cités dans la fiche */
  actors: string[];
}

export function directions(db: DB): Entity[] {
  // Ordre de l'organigramme de décembre 2026 (référentiel des directions)
  const order = ORG_REF.directions.map((d) => d.id);
  // Les directions archivées (fusionnées ou supprimées de l'organigramme) ne sont plus proposées
  const all = Object.values(db.entities).filter((e) => e.type === "actor" && e.f.kind === "Direction" && !e.f.parent && !e.f.archived);
  return all.sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.name.localeCompare(b.name);
  });
}

/** Directions qui utilisent directement une solution */
export function directUse(db: DB, s: Entity): Map<string, DirectUse> {
  const m = new Map<string, DirectUse>();
  const add = (actorId: string | undefined, owner: boolean) => {
    if (!actorId) return;
    const d = directionOf(db, actorId);
    if (!d || d.f.kind !== "Direction") return;
    const cur = m.get(d.id) || { owner: false, actors: [] };
    cur.owner ||= owner;
    if (!cur.actors.includes(actorId)) cur.actors.push(actorId);
    m.set(d.id, cur);
  };
  add(s.f.ownerService, true);
  for (const u of s.f.userServices || []) add(u, false);
  // Filiales sous leur direction (16 décembre) : une société utilisatrice compte pour la direction de sa filiale
  const ents = s.f.userEntities || [];
  if (ents.length) for (const e of Object.values(db.entities)) if (e.type === "actor" && e.f.filiale && e.f.company && ents.includes(e.f.company)) add(e.id, false);
  return m;
}

export interface UsageIndex {
  solutions: Entity[];
  direct: Map<string, Map<string, DirectUse>>;
  /** solution → direction → solution utilisée par la direction qui en dépend */
  indirect: Map<string, Map<string, string>>;
}

export function usageIndex(db: DB): UsageIndex {
  const solutions = Object.values(db.entities)
    .filter((e) => e.type === "application" && e.f.status !== "Décommissionnée")
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const direct = new Map(solutions.map((s) => [s.id, directUse(db, s)] as const));
  const indirect = new Map<string, Map<string, string>>();
  for (const s of solutions) {
    const imp = computeImpact(db, s.id, 6).impacted;
    const m = new Map<string, string>();
    // du plus proche au plus lointain, pour garder l'intermédiaire le plus parlant
    const touched = [...imp.entries()].filter(([id, v]) => v.level > 0 && db.entities[id]?.type === "application").sort((a, b) => a[1].level - b[1].level);
    for (const [t] of touched) {
      for (const d of direct.get(t)?.keys() || []) if (!direct.get(s.id)!.has(d) && !m.has(d)) m.set(d, t);
    }
    indirect.set(s.id, m);
  }
  return { solutions, direct, indirect };
}

/** Explication en clair d'une dépendance indirecte */
export function indirectReason(db: DB, s: string, via: string): string {
  const imp = computeImpact(db, s, 6).impacted;
  const chain: string[] = [];
  let cur: string | undefined = via;
  let guard = 0;
  while (cur && cur !== s && guard++ < 8) {
    chain.unshift(db.entities[cur]?.name || cur);
    cur = imp.get(cur)?.via;
  }
  return `Si « ${db.entities[s]?.name} » s'arrête : ${chain.join(" → ")} ${chain.length > 1 ? "sont touchés" : "est touché"}.`;
}

/** Directions puis leurs départements, pour les listes de choix (rattachement, direction utilisatrice). */
export function orgUnits(db: DB): { id: string; name: string; depth: number }[] {
  // Directions, puis leurs sous-directions et équipes, sur trois niveaux au plus (point 119)
  const out: { id: string; name: string; depth: number }[] = [];
  const kids = Object.values(db.entities).filter((e) => e.type === "actor" && (e.f.kind === "Équipe" || e.f.kind === "Département") && e.f.parent && !e.f.archived);
  const walk = (parent: string, depth: number) => {
    // Une sous-direction passe avant les équipes, puis l'ordre alphabétique
    for (const k of kids.filter((x) => x.f.parent === parent).sort(byOrgOrder)) {
      out.push({ id: k.id, name: k.name, depth });
      if (depth < 4) walk(k.id, depth + 1);
    }
  };
  for (const d of directions(db).filter((x) => !x.f.archived)) {
    out.push({ id: d.id, name: d.name, depth: 0 });
    walk(d.id, 1);
  }
  return out;
}
