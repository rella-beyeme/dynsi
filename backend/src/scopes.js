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

export const SCOPES = ["solutions", "cartographie", "flux", "infra", "parc", "arrivees"];
const LEVEL = { read: 1, write: 2 };

export const PRESETS = {
  referent: { solutions: "write" },
  infra: { solutions: "write", cartographie: "read", infra: "write", parc: "write" },
  dev: { solutions: "write", cartographie: "write", flux: "write", infra: "read" },
  support: { solutions: "write", arrivees: "write", parc: "read" },
};

/** Types lisibles par périmètre (en plus des solutions, de l'organigramme et des sites). */
const READ = {
  solutions: ["application"],
  cartographie: ["process", "data", "flow", "infra", "vendor"],
  flux: ["flow", "data"],
  infra: ["infra"],
  parc: ["device"],
  arrivees: ["profile", "arrival", "device"],
};
/** Types modifiables par périmètre (niveau « modification »). */
const WRITE = {
  solutions: ["application"],
  cartographie: [],
  flux: ["flow", "data"],
  infra: ["infra", "site"],
  parc: ["device", "site"],
  arrivees: ["profile", "arrival", "device"],
};
const ALWAYS_READ = ["application", "actor", "site"];

/** Ne garde que des périmètres connus, au niveau « read » ou « write ». */
export function cleanScopes(s) {
  const out = {};
  if (s && typeof s === "object") for (const k of SCOPES) if (s[k] === "read" || s[k] === "write") out[k] = s[k];
  return out;
}

/** Fusionne plusieurs jeux de périmètres en gardant le niveau le plus haut. */
export function mergeScopes(...list) {
  const out = {};
  for (const s of list)
    for (const [k, v] of Object.entries(cleanScopes(s))) if (!out[k] || LEVEL[v] > LEVEL[out[k]]) out[k] = v;
  return out;
}

/** Périmètres effectifs d'un déclarant : solutions + cochés à la main + venus des groupes. */
export const effectiveScopes = (row) => mergeScopes({ solutions: "write" }, row?.scopes, row?.scopes_groups);

const has = (scopes, k, lvl) => LEVEL[scopes?.[k]] >= LEVEL[lvl];

export function readableTypes(scopes) {
  const t = new Set(ALWAYS_READ);
  for (const k of SCOPES) if (has(scopes, k, "read")) for (const x of READ[k]) t.add(x);
  return t;
}
export function writableTypes(scopes) {
  const t = new Set();
  for (const k of SCOPES) if (has(scopes, k, "write")) for (const x of WRITE[k]) t.add(x);
  return t;
}
export const canSeeMap = (scopes) => has(scopes, "cartographie", "read");
export const canDrawScope = (scopes) => has(scopes, "cartographie", "write");

/** Périmètres donnés par les groupes AD / rôles Entra (noms de modèles). */
export function presetScopes(names) {
  return mergeScopes(...names.map((n) => PRESETS[n]).filter(Boolean));
}

// ---------------------------------------------------------------------
// Coûts et contrats : réservés à la DSI. Ni envoyés aux déclarants, ni
// modifiables par eux (leurs envois sont ignorés, la valeur est conservée).
// ---------------------------------------------------------------------
export const DSI_FIELDS = ["costModel", "subscriptionAnnual", "licensePurchase", "amortizationYears", "maintenanceAnnual", "otherAnnualCosts", "contractEnd", "noticeMonths", "tacitRenewal", "contractUrl", "contractRef", "vendorContact", "vendorEmail", "vendorPhone", "marketWatch", "purchasePrice"];
const ALT_DSI = ["annualCost", "oneOffCost"];

/** Retire les champs DSI d'une fiche avant de l'envoyer à un déclarant. */
export function stripDsi(fields) {
  const f = { ...fields };
  for (const k of DSI_FIELDS) delete f[k];
  if (Array.isArray(f.alternatives)) f.alternatives = f.alternatives.map((a) => {
    const o = { ...a };
    for (const k of ALT_DSI) delete o[k];
    return o;
  });
  return f;
}

/** Remet les champs DSI d'avant dans une fiche envoyée par un déclarant. */
export function keepDsi(next, before = {}) {
  const f = { ...next };
  for (const k of DSI_FIELDS) {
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
