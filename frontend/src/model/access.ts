// =====================================================================
// Rôles et accès (maquette validée le 28 décembre) : même règle que
// backend/src/access.js. Le serveur applique les droits ; ce fichier sert
// à l'affichage (menu, boutons, fiches, écran d'administration).
// =====================================================================
import type { FieldDef } from "./types";

export type AccessRole = "editor" | "business";
export type RoleAccess = { pages: string[]; costs: boolean; infra: boolean; write: boolean; validate: boolean };
export type RoleAccessSettings = Partial<Record<AccessRole, RoleAccess>>;

export const ACCESS_ROLES: { role: AccessRole; label: string }[] = [
  { role: "business", label: "Contributeur métier" },
  { role: "editor", label: "Contributeur (DSI)" },
];
export const ACCESS_PAGES: Record<AccessRole, string[]> = {
  editor: ["referentiel", "usages", "carto", "studio", "decouverte", "couts", "conformite", "risques", "fournisseurs", "capacite", "parc", "arrivees"],
  business: ["referentiel", "usages", "carto", "studio", "couts", "conformite", "risques", "fournisseurs"],
};

/** Ce que le rôle a sans réglage enregistré (comme avant le 28 décembre) */
export const defaultAccess = (role: AccessRole): RoleAccess => ({ pages: [...ACCESS_PAGES[role]], costs: true, infra: role === "editor", write: true, validate: role === "editor" });

/** Réglage qui s'applique à ce rôle, ou null (tout permis, comme avant) */
export function accessOf(settings: { roleAccess?: RoleAccessSettings } | undefined, role: string): RoleAccess | null {
  if (role !== "editor" && role !== "business") return null;
  const r = settings?.roleAccess?.[role];
  if (!r) return null;
  const a: RoleAccess = {
    pages: (r.pages || []).filter((p) => ACCESS_PAGES[role].includes(p)),
    costs: r.costs !== false,
    infra: role === "editor" ? r.infra !== false : false,
    write: r.write !== false,
    validate: role === "editor" ? r.validate !== false : false,
  };
  if (!a.infra) a.pages = a.pages.filter((p) => p !== "capacite");
  return a;
}

/** Champs de coûts et de contrats (mêmes listes que le serveur) */
const DSI_FIELDS = ["itScope", "costModel", "subscriptionAnnual", "licensePurchase", "amortizationYears", "maintenanceAnnual", "otherAnnualCosts", "noticeMonths", "tacitRenewal", "contractUrl", "contractRef", "vendorContact", "vendorEmail", "vendorPhone", "marketWatch", "purchasePrice", "takeover", "takeoverSkills", "codeOwnership", "dataExport", "reversibility", "hostingBySociety"];
const DIRECTION_FIELDS = ["annualEstimate", "costKind", "costNote", "commitment", "contractEnd", "costSplit", "unitPrice", "yearlyVolume", "billedBy"];
const COST_KEYS = new Set([...DSI_FIELDS, ...DIRECTION_FIELDS]);
/** Ce champ fait-il partie des coûts et contrats masqués quand le rôle ne les voit pas ? */
export const isCostField = (d: FieldDef) => COST_KEYS.has(d.key) || (!!d.custom && (!!d.dsiOnly || (d as any).visibility === "direction"));
