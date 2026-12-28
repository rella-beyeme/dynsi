// =====================================================================
// DynMapSI — modèle de données
// ---------------------------------------------------------------------
// Principe repris de DynDraw (agent.md) : le dessin n'est JAMAIS la
// base de données. Les objets du SI vivent ici ; les schémas (Studio)
// ne font que les référencer via customData.refId.
// Le modèle est volontairement générique (Entity + schéma de champs)
// pour permettre des champs personnalisés sans migration.
// =====================================================================

export type EntityType =
  | "application"
  | "process"
  | "infra"
  | "data"
  | "flow"
  | "actor"
  | "site"
  | "vendor"
  | "risk"
  | "device"
  | "profile"
  | "arrival";

export interface Entity {
  id: string;
  type: EntityType;
  name: string;
  code?: string;
  description?: string;
  /** Champs typés décrits dans schema.ts + champs personnalisés */
  f: Record<string, any>;
  source?: "manuel" | "import" | "découverte";
  createdAt: string;
  updatedAt: string;
}

export type RelationKind =
  | "supports" // application → process
  | "hosted_on" // application|infra → infra
  | "depends_on" // application → application|infra
  | "uses_data" // application → data
  | "located_at" // infra → site
  | "responsible" // actor → *
  | "provided_by"; // application|infra → vendor

export interface Relation {
  id: string;
  kind: RelationKind;
  from: string;
  to: string;
  role?: string;
}

export type FieldType =
  | "applist"
  | "text"
  | "textarea"
  | "number"
  | "select"
  | "multiselect"
  | "date"
  | "bool"
  | "ref"
  | "refs"
  | "url"
  | "money"
  | "alternatives"
  | "handlers"
  /** Coût par société : [{ entity, amount }] ; le total devient le coût annuel estimé (point 44) */
  | "costsplit"
  /** Hébergement par société : [{ server, entities }] (point 47) */
  | "hostsplit"
  /** Durée en heures, saisie en heures ou en jours (point 78) */
  | "duration"
  /** Étiquettes libres (point 97) */
  | "tags";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  refTypes?: EntityType[];
  group?: string;
  list?: boolean;
  help?: string;
  custom?: boolean;
  /** Filtre des objets proposés pour ref/refs : valeurs admises du champ « kind » */
  kinds?: string[];
  /** Champ obligatoire à la saisie */
  required?: boolean;
  /** Affiché seulement si la condition sur un autre champ est vraie */
  showIf?: { key: string; in?: string[]; notIn?: string[] };
  /** Tenu par l'application : ni saisi ni affiché dans la fiche */
  hidden?: boolean;
  /** Réservé à la DSI : masqué pour les déclarants */
  dsiOnly?: boolean;
  /** Champ personnalisé : qui le voit (tout le monde, la direction concernée, la DSI seulement) */
  visibility?: "all" | "direction" | "dsi";
  /** Valeurs proposées à la DSI seulement (ex. statut « En projet ») */
  dsiValues?: string[];
  /** Matériel : affiché seulement pour les types qui posent ces questions (catalogue) */
  qsets?: string[];
  /** Détail facultatif, replié dans les formulaires guidés */
  details?: boolean;
}

export const ALT_STATUSES = ["Analysée", "Envisagée", "À prioriser", "En cours de déploiement", "Déployée"] as const;
export type AltStatus = (typeof ALT_STATUSES)[number];

export interface Alternative {
  name: string;
  vendor?: string;
  hosting?: string;
  annualCost?: number;
  oneOffCost?: number;
  transitionWeeks?: number;
  difficulty?: number; // 1 (simple) à 5 (très difficile)
  dataMigration?: string;
  training?: string;
  pros?: string;
  cons?: string;
  status?: AltStatus;
}

export interface Framework {
  id: string;
  name: string;
  version?: string;
  editable: boolean;
}

export interface Requirement {
  id: string;
  frameworkId: string;
  ref: string;
  title: string;
  description?: string;
  appliesTo: EntityType[];
}

export type ComplianceStatus =
  | "Non évalué"
  | "Non conforme"
  | "Partiel"
  | "Conforme"
  | "Non applicable";

export interface Assessment {
  id: string;
  requirementId: string;
  entityId: string;
  status: ComplianceStatus;
  evidence?: string;
  assessedAt?: string;
  assessedBy?: string;
}

export type DiscoveryStatus = "À qualifier" | "Rapproché" | "Créé" | "Ignoré";

export interface DiscoveryItem {
  id: string;
  sourceId: string;
  kind: "logiciel" | "vm" | "équipement" | "flux" | "traitement-etl";
  label: string;
  hostname?: string;
  ip?: string;
  port?: number;
  detail?: string;
  installs?: number;
  lastActivity?: string;
  sourceHost?: string;
  targetHost?: string;
  status: DiscoveryStatus;
  matchedEntityId?: string;
  firstSeen: string;
  lastSeen: string;
  signal?: "shadow-it" | "orpheline" | "obsolète" | "inconnu";
}

export interface DiscoverySource {
  id: string;
  name: string;
  kind: string;
  feeds: string;
  mode: "API" | "Agent" | "Scan" | "Fichier";
  enabled: boolean;
  lastRun?: string;
  note?: string;
}

export interface VendorAnswer {
  questionId: string;
  answer: "Oui" | "Partiel" | "Non" | "—";
  evidence?: string;
}

export interface DiagramRevision {
  n: number;
  at: string;
  by: string;
  comment?: string;
  status: "Brouillon" | "Validée" | "Archivée" | "Obsolète";
  elements: any[];
  linkedIds: string[];
  sourceRevision?: number;
}

export interface Diagram {
  id: string;
  name: string;
  description?: string;
  elements: any[];
  files?: Record<string, any>;
  updatedAt: string;
  updatedBy: string;
  revisions: DiagramRevision[];
  /** Propriétaire (identifiant) : un brouillon n'est visible que de lui */
  owner?: string;
  /** Publié : visible de tous. Non publié : brouillon personnel. */
  published?: boolean;
  /** Vue générée en attente de conversion en éléments Excalidraw (ouverture dans le Studio) */
  pendingSkeleton?: any[];
  /** Lot 3 : type de schéma (point 65) ; vue d'un schéma d'infrastructure */
  kind?: DiagramKind;
  infraView?: "logique" | "physique";
  /** Droit de la personne connectée (envoyé par le serveur) */
  access?: DiagramAccess;
  ownerName?: string;
  /** Partages : connus du seul propriétaire (point 60) */
  shares?: DiagramShare[];
  /** Compteur du serveur : refuse l'écrasement entre deux personnes (point 69) */
  generation?: number;
  /** Schéma d'infrastructure (lot 4) : le site, et le plan au format d'Atlas */
  site?: string;
  graph?: InfraGraph;
}
export interface InfraGraph {
  nodes: { id: string; name: string; kind: string; ip: string; x: number; y: number; parent?: string; floor?: string; targetSite?: string }[];
  links: { id: string; a: string; b: string; pa: string; pb: string; ia: string; ib: string; type: string; status: string; vlan: string; note: string }[];
  nets: { id: string; cidr: string; vlan: string; name: string }[];
  marks?: any[];
  peerPositions?: { block: string; node: string; x: number; y: number }[];
}
export type DiagramKind = "applicatif" | "infrastructure";
export type DiagramAccess = "owner" | "write" | "read";
export interface DiagramShare {
  kind: "user" | "unit" | "everyone";
  principal: string;
  level: "read" | "write";
}

export interface SavedView {
  id: string;
  name: string;
  mode: MapMode;
  focusId?: string;
  depth?: number;
  layers: EntityType[];
  dataId?: string;
  createdBy: string;
  createdAt: string;
}

export type MapMode = "ecosysteme" | "urbanisation" | "flux" | "impact" | "dependances" | "liens";

export interface AuditEntry {
  id: string;
  at: string;
  by: string;
  action: "création" | "modification" | "suppression" | "validation" | "import" | "découverte" | "conformité";
  target: string;
  targetType?: string;
  targetId?: string;
  detail?: string;
}

export interface DB {
  version: number;
  entities: Record<string, Entity>;
  relations: Relation[];
  frameworks: Framework[];
  requirements: Requirement[];
  assessments: Assessment[];
  discoverySources: DiscoverySource[];
  discovery: DiscoveryItem[];
  vendorAnswers: Record<string, VendorAnswer[]>;
  diagrams: Diagram[];
  views: SavedView[];
  audit: AuditEntry[];
  customFields: Partial<Record<EntityType, FieldDef[]>>;
  /** Réglages des administrateurs (catalogue des types de matériel) */
  settings?: { deviceCatalog?: any; collect?: { deadline?: string | null; reviewSince?: string | null; target?: string | null }; modules?: { fleet?: boolean }; messages?: Record<string, { off?: boolean; text?: string }>; roleAccess?: import("./access").RoleAccessSettings };
  /** Administrateurs : personnes connectées sans accès (invités) */
  pendingAccess?: { id: number; display_name?: string; username: string; email?: string; access_request?: { need: string; direction?: string; note?: string; at: string } | null; last_login_at?: string }[];
  currentUser: string;
  /** Serveur : un serveur IA est configuré pour la veille du marché */
  ai?: boolean;
  /** Mode démonstration : rôle simulé de l'utilisateur courant */
  demoRole?: "admin" | "editor" | "business" | "declarant";
  /** Démonstration : périmètres du déclarant simulé */
  demoScopes?: Record<string, "read" | "write">;
}
