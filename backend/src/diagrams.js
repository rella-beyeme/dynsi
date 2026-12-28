// =====================================================================
// Schémas privés et partage (lot 3, points 59 à 69)
// - Un schéma est privé : seul son propriétaire le voit et le modifie.
// - Le propriétaire le partage avec des personnes, une direction, un
//   département, une équipe ou tout le monde, en lecture ou en modification.
// - Les administrateurs ne voient pas les schémas des autres ; ils ne
//   peuvent que désigner un nouveau propriétaire quand le compte du
//   propriétaire est désactivé (ou inconnu).
// - Un schéma d'infrastructure n'est ouvert qu'aux personnes qui ont accès
//   à la page Infrastructure (point 68).
// =====================================================================
import { q } from "./db.js";
import { ROLES } from "./security.js";
import { canDrawScope, canSeeMap } from "./scopes.js";
import { infraOk, pageOk, writeOk } from "./access.js";

export const KINDS = ["applicatif", "infrastructure"];
export const INFRA_VIEWS = ["logique", "physique"];
export const LEVELS = ["read", "write"];
export const SHARE_KINDS = ["user", "unit", "everyone"];
const RANK = { read: 1, write: 2, owner: 3 };

const LVL = { read: 1, write: 2 };
const hasScope = (scopes, k, lvl) => (LVL[scopes?.[k]] || 0) >= LVL[lvl];

/** Peut ouvrir la page Schémas */
export const seesStudio = (u) => (ROLES[u.role] >= ROLES.business && pageOk(u, "studio")) || (u.role === "declarant" && canSeeMap(u.scopes || {}));
/** Peut créer ou modifier un schéma */
export const drawsStudio = (u) => (ROLES[u.role] >= ROLES.business && pageOk(u, "studio") && writeOk(u)) || (u.role === "declarant" && canDrawScope(u.scopes || {}));
/** A accès à la page Infrastructure (DSI, ou déclarant avec le périmètre « infra ») */
export const seesInfra = (u) => (ROLES[u.role] >= ROLES.editor && infraOk(u)) || (u.role === "declarant" && hasScope(u.scopes || {}, "infra", "read"));

/** Le rattachement de la personne et tous ses parents (département → direction) */
export async function unitChain(unit) {
  if (!unit) return [];
  const r = await q(
    `WITH RECURSIVE up(id, parent, depth) AS (
       SELECT id, fields->>'parent', 0 FROM entity WHERE id = $1 AND type = 'actor'
       UNION ALL
       SELECT e.id, e.fields->>'parent', up.depth + 1 FROM entity e JOIN up ON e.id = up.parent WHERE up.depth < 8
     ) SELECT id FROM up`,
    [unit]
  );
  return r.rows.map((x) => x.id);
}

/**
 * Droit de la personne sur chaque schéma non supprimé : owner, write ou read.
 * Les schémas sans droit ne sont pas renvoyés.
 */
export async function accessMap(u, ids = null) {
  if (!seesStudio(u)) return new Map();
  const units = await unitChain(u.org_unit);
  const r = await q(
    `SELECT d.id, d.owner, d.kind,
            (SELECT CASE WHEN bool_or(s.level = 'write') THEN 'write' WHEN count(*) > 0 THEN 'read' END
               FROM diagram_share s
              WHERE s.diagram_id = d.id
                AND (s.kind = 'everyone' OR (s.kind = 'user' AND s.principal = $1) OR (s.kind = 'unit' AND s.principal = ANY($2)))) AS shared
       FROM diagram d
      WHERE d.deleted_at IS NULL ${ids ? "AND d.id = ANY($3)" : ""}`,
    ids ? [u.username, units, ids] : [u.username, units]
  );
  const out = new Map();
  for (const row of r.rows) {
    let level = row.owner === u.username ? "owner" : row.shared;
    if (!level) continue;
    if (row.kind === "infrastructure" && !seesInfra(u)) continue;
    // Lecture seule pour qui ne peut pas dessiner, même partagé en modification
    if (level === "write" && !drawsStudio(u)) level = "read";
    out.set(row.id, level);
  }
  return out;
}

export async function accessOf(u, id) {
  return (await accessMap(u, [id])).get(id);
}

export const atLeast = (level, min) => !!level && RANK[level] >= RANK[min];

/** Personne active à qui on peut partager ou transférer un schéma */
export async function activeUser(username) {
  return (await q("SELECT username, display_name, role, scopes, scopes_groups, org_unit, active FROM app_user WHERE username = $1", [username])).rows[0];
}
