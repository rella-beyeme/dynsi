// =====================================================================
// Référentiel de départ pour l'atelier de recensement
// ---------------------------------------------------------------------
// Uniquement des outils RÉELLEMENT cités par la DSI (réunions des
// 25/11 et 01/12/2026), plus des « fonctions à outiller » reprises des
// cartographies déjà faites, dont l'outil reste à identifier.
// Rien n'est inventé : aucun coût, aucun contrat, aucune criticité.
// Chaque fiche arrive « À valider » : l'atelier la confirme ou la corrige.
// =====================================================================
import type { DB, Entity, EntityType, Relation, RelationKind } from "./types";
import { orgEntities, dirId as D, teamId as T } from "./org";
import { buildSeed } from "./seed";

const NOW = "2026-12-01T18:00:00.000Z";
const PREFILL = { validation: "À valider", declaredBy: "dsi.prefill", declaredByName: "Pré-remplissage DSI — à confirmer en atelier" };

export function buildStarter(): DB {
  const base = buildSeed();
  const entities: Record<string, Entity> = {};
  const relations: Relation[] = [];
  let rid = 0;
  const E = (id: string, type: EntityType, name: string, f: Record<string, any> = {}, description?: string) =>
    (entities[id] = { id, type, name, f, description, createdAt: NOW, updatedAt: NOW, source: "import" });
  const S = (id: string, name: string, f: Record<string, any>, description?: string) => E(id, "application", name, { status: "En production", ...PREFILL, ...f }, description);
  const R = (kind: RelationKind, from: string, to: string, role?: string) => relations.push({ id: `rel-s${++rid}`, kind, from, to, role });

  for (const o of orgEntities(NOW)) entities[o.id] = o;

  // ---------------- Outils cités par leur nom ----------------
  S("app-sage", "Sage", {
    solutionType: "Logiciel / progiciel",
    editor: "Sage",
    domain: "Finance",
    ownerService: T("Comptabilité"),
    userServices: [T("Comptabilité")],
    businessPurpose: "Comptabilité (générale, auxiliaire, analytique) : comptabilisation des factures, paiements fournisseurs, fichier de paiement envoyé à la banque.",
  }, "Version à préciser (Sage X3 ?). On recense « la comptabilité », pas ses modules.");
  S("app-esker", "Esker", {
    solutionType: "SaaS",
    editor: "Esker",
    domain: "Finance",
    hosting: "SaaS",
    ownerService: T("Comptabilité"),
    userServices: [T("Comptabilité")],
    businessPurpose: "Réception et traitement des factures fournisseurs, puis envoi dans Sage pour comptabilisation.",
  }, "Société titulaire du contrat à préciser.");
  S("app-gescom", "Gescom", {
    solutionType: "Logiciel / progiciel",
    domain: "Commercial",
    businessPurpose: "Gestion commerciale (contrats, prévisions…). Déverse les factures vers la comptabilité.",
  }, "À confirmer : éditeur, service propriétaire, services utilisateurs. On recense Gescom, pas ses modules.");
  S("app-anael", "Anael", {
    solutionType: "Logiciel / progiciel",
    businessPurpose: "À préciser en atelier. Alimenté par Gescom (factures) : un arrêt de Gescom bloque Anael.",
  }, "Exemple cité en réunion : la comptabilité dépend de Gescom sans l'utiliser, via Anael.");
  S("app-bob", "Bob (demandes de maintenance)", {
    domain: "Socle IT",
    businessPurpose: "Demandes et suivi des interventions de maintenance sur les sites (électricité, ampoules, seuils de porte, espaces verts…), dont les vérifications réglementaires annuelles.",
    regulatory: "Vérifications électriques annuelles des sites : si l'outil s'arrête, le suivi de conformité n'est plus assuré.",
  }, "Outil autonome, sans échange avec les autres, mais forte dépendance probable. À ne pas confondre avec Bob d'IBM.");
  S("app-m365", "Microsoft 365", {
    solutionType: "SaaS",
    editor: "Microsoft",
    hosting: "SaaS",
    domain: "Socle IT",
    managedBy: "DSI",
    ownerService: T("Exploitation"),
    businessPurpose: "Messagerie et outils collaboratifs. Le compte Microsoft (Entra ID) sert aussi à se connecter aux applications internes.",
  }, "Périmètre exact à confirmer (messagerie, Teams, SharePoint…).");
  S("app-entra", "Entra ID (SSO Microsoft)", {
    solutionType: "Plateforme / middleware",
    editor: "Microsoft",
    hosting: "SaaS",
    domain: "Sécurité",
    managedBy: "DSI",
    ownerService: T("Exploitation"),
    businessPurpose: "Connexion unique (SSO) aux applications Microsoft et internes (DynProject, DynMapSI…).",
  });
  S("app-ad", "Active Directory", {
    solutionType: "Plateforme / middleware",
    editor: "Microsoft",
    hosting: "On-premise",
    domain: "Sécurité",
    managedBy: "DSI",
    ownerService: T("Exploitation"),
    businessPurpose: "Comptes et groupes Windows ; connexion aux applications internes par l'AD local.",
  });
  S("app-darktrace", "Darktrace", {
    solutionType: "Service managé",
    editor: "Darktrace",
    domain: "Sécurité",
    managedBy: "DSI",
    ownerService: D("DSI"),
    businessPurpose: "Détection des comportements anormaux sur le réseau. Peut aussi alimenter la découverte des flux.",
  });
  S("app-n8n", "n8n", {
    solutionType: "Plateforme / middleware",
    editor: "n8n (open source)",
    hosting: "On-premise",
    domain: "Data & BI",
    managedBy: "DSI",
    ownerService: D("DSI"),
    codeOwnership: "Open source",
    businessPurpose: "Automatisations et workflows entre applications (base du futur Dyn Workflow).",
  }, "Question ouverte : qui maintient les workflows créés (équipe IA ou équipe dev) ?");
  S("app-dynproject", "DynProject", {
    solutionType: "Développement interne",
    hosting: "On-premise",
    domain: "Socle IT",
    managedBy: "DSI",
    ownerService: D("DSI"),
    codeOwnership: "Dyneff",
    takeover: "Interne",
    businessPurpose: "Suivi des projets.",
  });
  S("app-dynsi", "DynMapSI", {
    solutionType: "Développement interne",
    hosting: "On-premise",
    domain: "Socle IT",
    managedBy: "DSI",
    ownerService: D("DSI"),
    codeOwnership: "Dyneff",
    takeover: "Interne",
    businessPurpose: "Cartographie du SI : solutions, coûts, dépendances, impacts.",
  }, "Remplace DynDraw (schémas draw.io) et réunit le prototype DynMap (recensement, coûts) et la cartographie dynCarto.");
  S("app-dynia", "DynIA", {
    solutionType: "IA",
    status: "En projet",
    hosting: "On-premise",
    managedBy: "DSI",
    ownerService: D("DSI"),
    codeOwnership: "Dyneff",
    businessPurpose: "Assistant IA interne (à venir).",
  });

  // ---------------- Fonctions à outiller : l'outil reste à identifier ----------------
  const TODO = "Fonction reprise des cartographies existantes : nommer l'outil réel en atelier, puis compléter la fiche.";
  const F = (id: string, name: string, owner: string, users: string[], domain: string, purpose: string) =>
    S(id, name, { ownerService: owner, userServices: users, domain, businessPurpose: purpose }, TODO);
  F("app-fn-caisse", "Caisse des stations-service (outil à identifier)", T("Direction Retail"), [T("Stations routières"), T("Stations autoroutières – Région Nord"), T("Stations autoroutières – Région Sud")], "Réseau stations", "Encaisser les clients en station (carburant, boutique, cartes).");
  F("app-fn-cartes", "Gestion des cartes carburant (outil à identifier)", T("Cartes"), [T("Cartes"), T("Professionnels & Transporteurs")], "Cartes carburant B2B", "Émettre les cartes, suivre les transactions et facturer les clients professionnels.");
  F("app-fn-fioul", "Commande de fioul en ligne (site à identifier)", T("Direction Détail"), [T("ADV Détail"), T("Web")], "Fioul & livraison", "Permettre aux particuliers de commander leur fioul.");
  F("app-fn-tournees", "Planification des tournées (outil à identifier)", T("Dispatch"), [T("Dispatch")], "Fioul & livraison", "Organiser les tournées de livraison des camions.");
  F("app-fn-telemesure", "Télémesure des cuves (outil à identifier)", T("Approvisionnements"), [T("Approvisionnements")], "Logistique & dépôts", "Suivre à distance le niveau des cuves clients et des stations.");
  F("app-fn-paie", "Paie et RH (outil à identifier)", T("Ressources humaines"), [T("Ressources humaines")], "RH", "Paie, dossiers salariés, temps et absences.");
  F("app-fn-gazelec", "Gestion des contrats GazElec (outil à identifier)", D("GazElec"), [T("Agence GazElec – Pôle Vente"), T("Agence GazElec – Back Office")], "GazElec", "Souscription et suivi des contrats gaz et électricité.");
  F("app-fn-reporting", "Reporting et tableaux de bord (outil à identifier)", T("Contrôle de gestion"), [T("Contrôle de gestion"), D("Direction générale")], "Data & BI", "Tableaux de bord de pilotage.");

  // ---------------- Infrastructure connue ----------------
  E("inf-vm-dynproject", "infra", "VM dynproject", { kind: "Machine virtuelle", env: "Production", status: "En service" }, "Héberge les applications internes (DynProject, DynMapSI…) derrière le proxy Caddy.");
  for (const a of ["app-dynproject", "app-dynsi", "app-dynia"]) R("hosted_on", a, "inf-vm-dynproject");
  for (const a of ["app-dynproject", "app-dynsi"]) (R("depends_on", a, "app-entra"), R("depends_on", a, "app-ad"));

  // ---------------- Données et flux cités en réunion ----------------
  E("dat-fact-fourn", "data", "Factures fournisseurs", { category: "Finance", classification: "Interne", retention: "10 ans (obligation comptable)" });
  E("dat-fact-gescom", "data", "Factures issues de Gescom", { category: "Finance", classification: "Interne" });
  E("flx-esker-sage", "flow", "Factures fournisseurs Esker → Sage", { source: "app-esker", target: "app-sage", data: ["dat-fact-fourn"], status: "En service" }, "Cité en réunion du 01/12. Protocole et fréquence à préciser.");
  E("flx-gescom-anael", "flow", "Factures Gescom → Anael", { source: "app-gescom", target: "app-anael", data: ["dat-fact-gescom"], status: "En service" }, "Exemple cité en réunion du 01/12 : à confirmer.");
  R("uses_data", "app-esker", "dat-fact-fourn", "Producteur");
  R("uses_data", "app-sage", "dat-fact-fourn", "Consommateur");

  // ---------------- Processus cité en réunion : la facture fournisseur ----------------
  E("pro-fact-fourn", "process", "Traiter une facture fournisseur", { level: "Processus" }, "Déroulé cité en réunion du 01/12, à compléter en atelier. Sert aussi de base à la recette.");
  const steps: [string, string, string[]][] = [
    ["pro-ff-1", "Réceptionner la facture fournisseur", ["app-esker"]],
    ["pro-ff-2", "Pousser la facture dans Sage", ["app-esker", "app-sage"]],
    ["pro-ff-3", "Comptabiliser la facture", ["app-sage"]],
    ["pro-ff-4", "Payer le fournisseur", ["app-sage"]],
    ["pro-ff-5", "Envoyer le fichier de paiement à la banque", ["app-sage"]],
  ];
  steps.forEach(([id, name, sols], i) => {
    E(id, "process", name, { level: "Activité", parent: "pro-fact-fourn", next: steps[i + 1]?.[0] });
    for (const s of sols) R("supports", s, id);
  });
  R("responsible", T("Comptabilité"), "pro-fact-fourn", "Référent métier");

  return {
    ...base,
    entities,
    relations,
    assessments: [],
    discovery: [],
    vendorAnswers: {},
    views: [],
    diagrams: [],
    customFields: {},
    audit: [
      { id: "aud-start", at: NOW, by: "Système", action: "import", target: "Référentiel de départ", targetType: "application", detail: "Outils cités par la DSI et fonctions à outiller, à confirmer en atelier" },
    ],
  } as DB;
}
