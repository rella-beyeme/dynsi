// =====================================================================
// Rôles et accès (maquette validée le 28 décembre)
// L'administrateur choisit, pour tous les « Contributeur (DSI) » et tous les
// « Contributeur métier », les pages visibles et quatre droits. Sans réglage
// enregistré, rien ne change : le rôle garde tout ce qu'il avait.
// Même règle que frontend/src/model/access.js (affichage).
// =====================================================================
import { DSI_FIELDS, DIRECTION_FIELDS, stripDsi, keepDsi } from "./scopes.js";

export const ACCESS_ROLES = ["editor", "business"];
/** Pages que l'administrateur peut ouvrir ou fermer, par rôle (le tableau de bord reste toujours visible) */
export const ACCESS_PAGES = {
  editor: ["referentiel", "usages", "carto", "studio", "decouverte", "couts", "conformite", "risques", "fournisseurs", "capacite", "parc", "arrivees"],
  business: ["referentiel", "usages", "carto", "studio", "couts", "conformite", "risques", "fournisseurs"],
};

/** Nettoie le réglage envoyé par l'administrateur */
export function cleanAccess(v) {
  const out = {};
  for (const role of ACCESS_ROLES) {
    const r = v && typeof v === "object" ? v[role] : undefined;
    if (!r || typeof r !== "object") continue;
    const pages = Array.isArray(r.pages) ? [...new Set(r.pages.filter((p) => ACCESS_PAGES[role].includes(p)))] : [...ACCESS_PAGES[role]];
    out[role] = {
      pages,
      costs: r.costs !== false,
      infra: role === "editor" ? r.infra !== false : false,
      write: r.write !== false,
      validate: role === "editor" ? r.validate !== false : false,
    };
    // Sans l'infrastructure, la page Capacité des serveurs n'a pas de sens
    if (!out[role].infra) out[role].pages = out[role].pages.filter((p) => p !== "capacite");
  }
  return out;
}

/** Réglage qui s'applique à ce rôle, ou undefined (tout permis, comme avant) */
export function accessFor(all, role) {
  if (!ACCESS_ROLES.includes(role)) return undefined;
  const r = cleanAccess(all || {})[role];
  return r || undefined;
}

export const pageOk = (u, p) => !u?.access || u.access.pages.includes(p);
export const costsOk = (u) => !u?.access || u.access.costs;
export const infraOk = (u) => !u?.access || u.access.infra;
export const writeOk = (u) => !u?.access || u.access.write;
export const validateOk = (u) => !u?.access || u.access.validate;

/** Champs de coûts et de contrats retirés pour un rôle qui ne les voit pas */
export const COST_FIELDS = [...DSI_FIELDS, ...DIRECTION_FIELDS];

/** Fiche telle que cet utilisateur peut la voir */
export function viewFields(u, fields, reserved) {
  if (costsOk(u)) return fields;
  const extra = reserved ? { dsi: [...reserved.dsi, ...reserved.direction], direction: [] } : undefined;
  return stripDsi(fields || {}, false, extra);
}

/** Fiche envoyée par cet utilisateur : il ne change pas les coûts qu'il ne voit pas */
export function keepFields(u, next, before, reserved) {
  if (costsOk(u)) return next;
  const extra = reserved ? { dsi: [...reserved.dsi, ...reserved.direction], direction: [] } : undefined;
  return keepDsi(next, before || {}, false, extra);
}
