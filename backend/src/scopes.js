// =====================================================================
// Périmètres des déclarants (DynMapSI)
// ---------------------------------------------------------------------
// Un déclarant a toujours le périmètre « Solutions » (déclarer et compléter
// les fiches, relues par la DSI). L'administrateur lui ouvre d'autres
// périmètres, en consultation ou en modification. Un modèle d'accès
// coche plusieurs périmètres d'un coup ; les groupes AD / rôles Entra
// peuvent en donner un à la connexion. Les périmètres cochés à la main et
// ceux venus des groupes s'additionnent.
// Le serveur applique ces périmètres : il n'envoie que les données
// consultables et refuse toute modification hors périmètre.
// =====================================================================

/**
 * Droits par page (point 16, maquettes du 8 décembre) : les rubriques du menu.
 * Anciennes clés reprises : « pilotage » = Conformité + Risques ; « cartographie »
 * ouvrait aussi « Qui utilise quoi ? » et le Studio ; « flux » ouvre les bases de données.
 */
export const SCOPES = ["solutions", "flux", "usages", "cartographie", "studio", "couts", "conformite", "risques", "fournisseurs", "infra", "parc", "arrivees"];
/** Pages qui ne s'ouvrent qu'en consultation (vues calculées ou tenues par la DSI) */
const READ_ONLY = ["usages", "cartographie", "couts", "conformite", "risques"];
const LEVEL = { read: 1, write: 2 };

export const PRESETS = {
  referent: { solutions: "write" },
  infra: { solutions: "write", usages: "read", cartographie: "read", studio: "read", infra: "write", parc: "write" },
  dev: { solutions: "write", usages: "read", cartographie: "read", studio: "write", flux: "write", infra: "read" },
  support: { solutions: "write", arrivees: "write", parc: "read" },
  manager: { solutions: "write", usages: "read", cartographie: "read", studio: "read", conformite: "read", risques: "read" },
};

/** Types lisibles par page (en plus des solutions, de l'organigramme et des sites). */
const READ = {
  solutions: ["application"],
  flux: ["data"],
  usages: [],
  cartographie: ["data", "infra", "vendor"],
  studio: [],
  couts: [],
  conformite: [],
  risques: ["risk"],
  fournisseurs: ["vendor"],
  infra: ["infra"],
  parc: ["device"],
  arrivees: ["profile", "arrival", "device"],
};
/** Types modifiables par page (niveau « modification »). */
const WRITE = {
  solutions: ["application"],
  flux: ["data"],
  studio: [],
  fournisseurs: ["vendor"],
  infra: ["infra", "site"],
  parc: ["device", "site"],
  arrivees: ["profile", "arrival", "device"],
};
const ALWAYS_READ = ["application", "actor", "site"];

/** Reprend les anciennes clés dans les nouvelles (sans perte de droit) */
function expandLegacy(s) {
  const o = { ...(s || {}) };
  if (o.pilotage) {
    o.conformite ||= "read";
    o.risques ||= "read";
    delete o.pilotage;
  }
  if (o.cartographie) {
    o.usages ||= "read";
    o.studio ||= o.cartographie;
    if (o.cartographie === "write") o.cartographie = "read";
  }
  return o;
}

/** Ne garde que des pages connues, au niveau « read » ou « write ». */
export function cleanScopes(s) {
  const out = {};
  const x = expandLegacy(s && typeof s === "object" ? s : {});
  for (const k of SCOPES) if (x[k] === "read" || x[k] === "write") out[k] = READ_ONLY.includes(k) || !WRITE[k] ? "read" : x[k];
  return out;
}

/** Fusionne plusieurs jeux de droits en gardant le niveau le plus haut. */
export function mergeScopes(...list) {
  const out = {};
  for (const s of list)
    for (const [k, v] of Object.entries(cleanScopes(s))) if (!out[k] || LEVEL[v] > LEVEL[out[k]]) out[k] = v;
  return out;
}

/** Droits effectifs d'un déclarant : Référentiel SI en modification (sauf s'il est réglé en consultation), + cochés à la main + groupes. */
export const effectiveScopes = (row) => {
  const own = cleanScopes(row?.scopes);
  return mergeScopes({ solutions: own.solutions === "read" ? "read" : "write" }, own, row?.scopes_groups);
};

const has = (scopes, k, lvl) => LEVEL[scopes?.[k]] >= LEVEL[lvl];

export function readableTypes(scopes) {
  const t = new Set(ALWAYS_READ);
  for (const k of SCOPES) if (has(scopes, k, "read")) for (const x of READ[k] || []) t.add(x);
  return t;
}
export function writableTypes(scopes) {
  const t = new Set();
  for (const k of SCOPES) if (has(scopes, k, "write")) for (const x of WRITE[k] || []) t.add(x);
  if (scopes?.solutions === "read") t.delete("application");
  return t;
}
export const canSeeMap = (scopes) => has(scopes, "cartographie", "read") || has(scopes, "studio", "read");
export const canDrawScope = (scopes) => has(scopes, "studio", "write");
/** Conformité NIS 2 : référentiels et évaluations en consultation */
export const canPilot = (scopes) => has(scopes, "conformite", "read");

/** Périmètres donnés par les groupes AD / rôles Entra (noms de modèles). */
export function presetScopes(names) {
  return mergeScopes(...names.map((n) => PRESETS[n]).filter(Boolean));
}

// ---------------------------------------------------------------------
// Coûts et contrats
// - DSI_FIELDS : réservés à la DSI. Ni envoyés aux déclarants, ni
//   modifiables par eux (leurs envois sont ignorés, la valeur est conservée).
// - DIRECTION_FIELDS : coût estimé et engagement. Le déclarant les voit et
//   les saisit pour les solutions de sa direction (propriétaire ou
//   utilisatrice) ; ceux des autres directions restent à la DSI.
// ---------------------------------------------------------------------
export const DSI_FIELDS = ["itScope", "costModel", "subscriptionAnnual", "licensePurchase", "amortizationYears", "maintenanceAnnual", "otherAnnualCosts", "noticeMonths", "tacitRenewal", "contractUrl", "contractRef", "vendorContact", "vendorEmail", "vendorPhone", "marketWatch", "purchasePrice",
  // Reprise (point 49) et hébergement par société (point 47) : complétés par la DSI
  "takeover", "takeoverSkills", "codeOwnership", "dataExport", "reversibility", "hostingBySociety"];
export const DIRECTION_FIELDS = ["annualEstimate", "costKind", "costNote", "commitment", "contractEnd", "costSplit", "unitPrice", "yearlyVolume", "billedBy"];
const ALT_DSI = ["annualCost", "oneOffCost"];

/** Champs personnalisés réservés (Paramètres → Champs des fiches) : « dsi » ou « direction » */
export function customReserved(rows, type) {
  const defs = (rows.find((r) => r.entity_type === type)?.fields || []).filter((d) => d && d.key);
  return { dsi: defs.filter((d) => d.visibility === "dsi" || d.dsiOnly).map((d) => d.key), direction: defs.filter((d) => d.visibility === "direction").map((d) => d.key) };
}

/** Types qui ne sont plus gérés (8 décembre) : gardés en base, plus envoyés ni modifiables */
export const HIDDEN_TYPES = ["process", "flow"];

/** Direction d'un acteur (lui-même s'il est une direction), d'après les fiches de l'organigramme */
export function directionOf(actors, id) {
  let a = id ? actors.get(id) : undefined;
  let cur = id;
  for (let i = 0; a && a.kind !== "Direction" && a.parent && i < 6; i++) {
    cur = a.parent;
    a = actors.get(cur);
  }
  return a && a.kind === "Direction" ? cur : undefined;
}
export const actorMap = (rows) => new Map(rows.filter((r) => r.type === "actor").map((r) => [r.id, { kind: r.fields?.kind, parent: r.fields?.parent, filiale: !!r.fields?.filiale, company: r.fields?.company }]));

/** La solution concerne-t-elle la direction de cet utilisateur (propriétaire ou utilisatrice) ? */
export function ofMyDirection(actors, user, fields) {
  const mine = directionOf(actors, user?.org_unit);
  if (!mine || !fields) return false;
  if ([fields.ownerService, ...(Array.isArray(fields.userServices) ? fields.userServices : [])].some((a) => a && directionOf(actors, a) === mine)) return true;
  // Filiales sous leur direction (16 décembre) : une société utilisatrice compte pour la direction de sa filiale
  const ents = Array.isArray(fields.userEntities) ? fields.userEntities : [];
  if (!ents.length) return false;
  for (const [id, a] of actors) if (a.filiale && a.company && ents.includes(a.company) && directionOf(actors, id) === mine) return true;
  return false;
}

/** Retire les champs réservés d'une fiche avant de l'envoyer à un déclarant. */
export function stripDsi(fields, mine = false, extra = { dsi: [], direction: [] }) {
  const f = { ...fields };
  for (const k of [...DSI_FIELDS, ...extra.dsi]) delete f[k];
  if (!mine) for (const k of [...DIRECTION_FIELDS, ...extra.direction]) delete f[k];
  if (Array.isArray(f.alternatives)) f.alternatives = f.alternatives.map((a) => {
    const o = { ...a };
    for (const k of ALT_DSI) delete o[k];
    return o;
  });
  return f;
}

/** Remet les champs réservés d'avant dans une fiche envoyée par un déclarant. */
export function keepDsi(next, before = {}, mine = false, extra = { dsi: [], direction: [] }) {
  const f = { ...next };
  for (const k of [...DSI_FIELDS, ...extra.dsi, ...(mine ? [] : [...DIRECTION_FIELDS, ...extra.direction])]) {
    if (before[k] !== undefined) f[k] = before[k];
    else delete f[k];
  }
  if (Array.isArray(f.alternatives)) {
    const prev = Array.isArray(before.alternatives) ? before.alternatives : [];
    f.alternatives = f.alternatives.map((a) => {
      const o = { ...a };
      for (const k of ALT_DSI) delete o[k];
      const old = prev.find((p) => p?.name && p.name === a?.name);
      if (old) for (const k of ALT_DSI) if (old[k] !== undefined) o[k] = old[k];
      return o;
    });
  }
  return f;
}
