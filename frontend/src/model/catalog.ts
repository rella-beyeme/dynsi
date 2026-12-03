// =====================================================================
// Catalogue des types de matériel (revue des formulaires, 3 décembre 2026)
// - Quatre types favoris en vignettes : PC portable, PC fixe, PC cyber, Téléphone ;
// - le reste, rangé par famille, se déroule avec « Plus de types » ;
// - chaque type pose ses propres questions (jeu de questions) ;
// - les serveurs et équipements d'infrastructure deviennent une fiche
//   « Composant d'infra » : un seul objet, visible aussi dans la capacité.
// Les administrateurs modifient ce catalogue dans Paramètres → Types de matériel.
// =====================================================================
import type { DB } from "./types";

export type QuestionSet = "poste" | "mobile" | "serveur" | "stockage" | "reseau" | "terrain" | "bureau" | "aucune";

export interface DeviceType {
  /** Libellé, enregistré tel quel dans la fiche (champ « kind ») */
  name: string;
  family: string;
  /** Icône lucide */
  icon: string;
  questions: QuestionSet;
  /** Fiche créée : matériel du parc, ou composant d'infrastructure (serveurs) */
  target: "device" | "infra";
  /** Type de composant d'infra créé (target = infra) */
  infraKind?: string;
  /** Vignette en tête du formulaire */
  favorite?: boolean;
  /** Retiré du formulaire, gardé pour les fiches existantes */
  archived?: boolean;
}

export interface DeviceCatalog {
  version: 1;
  families: string[];
  types: DeviceType[];
  /** Préfixe des numéros d'inventaire proposés automatiquement (vide : pas de numérotation) */
  inventoryPrefix: string;
}

export const QUESTION_SETS: Record<QuestionSet, string> = {
  poste: "Poste de travail : nom réseau, système, BitLocker",
  mobile: "Téléphone, tablette : ligne, opérateur, IMEI, Intune",
  serveur: "Serveur : cœurs, mémoire, stockage, GPU, emplacement",
  stockage: "Stockage, sauvegarde : capacité, emplacement",
  reseau: "Réseau : IP, ports, version, fin de support",
  terrain: "Station : contrat monétique, IP",
  bureau: "Bureau, impression : IP, contrat de location",
  aucune: "Aucune question propre",
};

/** Icônes proposées dans l'éditeur du catalogue */
export const CATALOG_ICONS = ["Laptop", "Monitor", "ShieldCheck", "Smartphone", "Tablet", "Router", "Cable", "Tv", "Server", "Cpu", "HardDrive", "DatabaseBackup", "Network", "BrickWall", "Wifi", "BatteryCharging", "CreditCard", "Store", "Fuel", "Gauge", "Truck", "Printer", "ScanLine", "ScanBarcode", "Video", "Keyboard", "Cctv", "Package", "Box"];

/** PC cyber : une vignette, deux préparations (les besoins PRA des sites les distinguent) */
export const PC_CYBER = { internet: "PC cyber « Internet »", reseau: "PC cyber « réseau »" };

const T = (name: string, family: string, icon: string, questions: QuestionSet, extra: Partial<DeviceType> = {}): DeviceType => ({ name, family, icon, questions, target: "device", ...extra });

export const DEFAULT_CATALOG: DeviceCatalog = {
  version: 1,
  inventoryPrefix: "INV-",
  families: ["Postes et mobilité", "Serveurs et stockage", "Réseau et sécurité", "Stations et terrain", "Impression et bureau", "Autre"],
  types: [
    T("PC portable", "Postes et mobilité", "Laptop", "poste", { favorite: true }),
    T("PC fixe", "Postes et mobilité", "Monitor", "poste", { favorite: true }),
    T(PC_CYBER.internet, "Postes et mobilité", "ShieldCheck", "poste", { favorite: true }),
    T(PC_CYBER.reseau, "Postes et mobilité", "ShieldCheck", "poste", { favorite: true }),
    T("Téléphone mobile", "Postes et mobilité", "Smartphone", "mobile", { favorite: true }),
    T("Client léger", "Postes et mobilité", "Monitor", "poste"),
    T("Tablette", "Postes et mobilité", "Tablet", "mobile"),
    T("Routeur 4G", "Postes et mobilité", "Router", "mobile"),
    T("Station d'accueil", "Postes et mobilité", "Cable", "aucune"),
    T("Écran", "Postes et mobilité", "Tv", "aucune"),
    T("Serveur physique", "Serveurs et stockage", "Server", "serveur", { target: "infra", infraKind: "Serveur physique" }),
    T("Serveur IA (GPU)", "Serveurs et stockage", "Cpu", "serveur", { target: "infra", infraKind: "Serveur IA (GPU)" }),
    T("Baie de stockage", "Serveurs et stockage", "HardDrive", "stockage", { target: "infra", infraKind: "Stockage / sauvegarde" }),
    T("Serveur de sauvegarde", "Serveurs et stockage", "DatabaseBackup", "stockage", { target: "infra", infraKind: "Stockage / sauvegarde" }),
    T("Switch", "Réseau et sécurité", "Network", "reseau", { target: "infra", infraKind: "Équipement réseau" }),
    T("Pare-feu", "Réseau et sécurité", "BrickWall", "reseau", { target: "infra", infraKind: "Pare-feu" }),
    T("Borne Wi-Fi", "Réseau et sécurité", "Wifi", "reseau"),
    T("Onduleur", "Réseau et sécurité", "BatteryCharging", "reseau"),
    T("Terminal de paiement", "Stations et terrain", "CreditCard", "terrain"),
    T("Caisse", "Stations et terrain", "Store", "terrain"),
    T("Automate 24/24", "Stations et terrain", "Fuel", "terrain"),
    T("Jauge connectée", "Stations et terrain", "Gauge", "terrain"),
    T("Terminal embarqué", "Stations et terrain", "Truck", "mobile"),
    T("Imprimante", "Impression et bureau", "Printer", "bureau"),
    T("Scanner", "Impression et bureau", "ScanLine", "bureau"),
    T("Douchette", "Impression et bureau", "ScanBarcode", "aucune"),
    T("Visio", "Impression et bureau", "Video", "bureau"),
    T("Autre matériel", "Autre", "Package", "aucune"),
  ],
};

/** Catalogue en vigueur : celui des paramètres, sinon le catalogue par défaut. */
export function catalogOf(db: Pick<DB, "settings">): DeviceCatalog {
  const c = db.settings?.deviceCatalog as DeviceCatalog | undefined;
  return c && Array.isArray(c.types) && c.types.length ? c : DEFAULT_CATALOG;
}

// Le formulaire générique et les listes ont besoin des libellés sans accès direct à la base :
// le store tient ce registre à jour à chaque chargement ou modification du catalogue.
let current: DeviceCatalog = DEFAULT_CATALOG;
export const setCurrentCatalog = (c: DeviceCatalog) => {
  current = c;
};
export const currentCatalog = () => current;
/** Types enregistrés dans une fiche du parc (matériel), archivés compris */
export const deviceKinds = () => current.types.filter((t) => t.target === "device").map((t) => t.name);
export const typeOf = (kind?: string) => current.types.find((t) => t.name === kind);
export const questionsOf = (kind?: string): QuestionSet => typeOf(kind)?.questions || "aucune";

/** Nom proposé : « Type – site – n° de série » (ou « Lot de 10 PC portable – site ») */
export function proposeName(o: { kind: string; serial?: string; site?: string; model?: string; quantity?: number; hostname?: string }): string {
  const short = (s?: string) => (s ? s.replace(/^Site\s+/i, "").split(/\s+[–-]\s+/)[0] : "");
  const label = o.kind.replace(/ « (.+) »$/, " $1");
  if (o.quantity && o.quantity > 1) return [`Lot de ${o.quantity} ${label}`, short(o.site)].filter(Boolean).join(" – ");
  return [o.hostname || label, short(o.site), o.serial || o.model].filter(Boolean).join(" – ");
}

/** Prochain numéro d'inventaire libre : préfixe + année + numéro (ex. INV-2026-0042) */
export function nextInventory(db: DB, prefix: string, taken: Set<string> = new Set()): string {
  if (!prefix) return "";
  const year = new Date().getFullYear();
  const base = `${prefix}${year}-`;
  let max = 0;
  for (const e of Object.values(db.entities)) {
    const v = String(e.f?.inventoryNumber || "");
    if (v.startsWith(base)) max = Math.max(max, Number(v.slice(base.length)) || 0);
  }
  for (const v of taken) if (v.startsWith(base)) max = Math.max(max, Number(v.slice(base.length)) || 0);
  return `${base}${String(max + 1).padStart(4, "0")}`;
}
