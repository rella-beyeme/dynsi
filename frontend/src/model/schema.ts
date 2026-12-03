import { helpFor } from "./help";
import { deviceKinds, questionsOf } from "./catalog";
import type { EntityType, FieldDef, RelationKind } from "./types";

// ---------------------------------------------------------------------
// Libellés, couleurs et icônes par type d'objet
// ---------------------------------------------------------------------

export interface TypeMeta {
  label: string;
  plural: string;
  color: string; // trait
  bg: string; // fond
  icon: string; // nom lucide
  layer: string; // couche ANSSI
}

export const TYPES: Record<EntityType, TypeMeta> = {
  process: { label: "Processus", plural: "Processus & activités", color: "#7c3aed", bg: "#f3e8ff", icon: "Workflow", layer: "Métier" },
  application: { label: "Solution", plural: "Solutions", color: "#EF3125", bg: "#fde8eb", icon: "AppWindow", layer: "Applicative" },
  data: { label: "Donnée", plural: "Données", color: "#0e7490", bg: "#dff5f9", icon: "Database", layer: "Données" },
  flow: { label: "Flux", plural: "Flux", color: "#475569", bg: "#eef2f6", icon: "ArrowLeftRight", layer: "Applicative" },
  infra: { label: "Composant d'infra", plural: "Infrastructure", color: "#1d4ed8", bg: "#e3ecff", icon: "Server", layer: "Infrastructure" },
  site: { label: "Site", plural: "Sites", color: "#a16207", bg: "#fdf3d7", icon: "MapPin", layer: "Physique" },
  actor: { label: "Acteur", plural: "Acteurs & organisation", color: "#018752", bg: "#dcfce7", icon: "Users", layer: "Écosystème" },
  vendor: { label: "Fournisseur", plural: "Fournisseurs", color: "#be185d", bg: "#fce7f3", icon: "Handshake", layer: "Écosystème" },
  risk: { label: "Risque", plural: "Risques", color: "#b45309", bg: "#fef3c7", icon: "ShieldAlert", layer: "Gouvernance" },
  device: { label: "Matériel", plural: "Parc matériel", color: "#4338ca", bg: "#e0e7ff", icon: "Laptop", layer: "Parc" },
  profile: { label: "Profil de poste", plural: "Profils de poste", color: "#0f766e", bg: "#ccfbf1", icon: "IdCard", layer: "Parc" },
  arrival: { label: "Arrivée", plural: "Arrivées", color: "#c2410c", bg: "#ffedd5", icon: "UserPlus", layer: "Parc" },
};

export const CRITICALITY = ["Faible", "Moyenne", "Élevée", "Vitale"];
export const CRIT_COLOR: Record<string, string> = {
  Faible: "#64748b",
  Moyenne: "#0e7490",
  Élevée: "#d97706",
  Vitale: "#EF3125",
};
export const ENVIRONMENTS = ["Production", "Préproduction", "Recette", "Test", "Développement"];
export const DIC = ["1 - Faible", "2 - Moyen", "3 - Fort", "4 - Très fort"];
/** Types de solution en mots du métier (revue du 2 décembre 2026) */
export const SOLUTION_TYPES = [
  "Logiciel installé sur le poste",
  "Application en ligne d'un fournisseur",
  "Application développée par Dyneff",
  "Site web",
  "Fichier Excel ou Access",
  "Assistant IA",
  "Équipement avec son logiciel",
  "Service géré par un prestataire",
  "Brique technique (DSI)",
  "Je ne sais pas",
];
/** Statuts d'une solution de rechange */
export { ALT_STATUSES } from "./types";
export const TAKEOVER = ["À trancher", "Interne", "Prestataire", "Les deux", "Impossible"];
/** Matériel du parc */
/** Types du parc : tenus par le catalogue (Paramètres → Types de matériel), relus à chaque appel de fieldsFor */
export const DEVICE_KINDS: string[] = [];
export const DEVICE_STATUS = ["En stock", "Attribué", "Réservé PRA", "En réparation", "Réformé"];
/** Besoins PRA d'un site : champ du site ↔ type de matériel */
export const PRA_NEEDS: [string, string][] = [
  ["praPcInternet", "PC cyber « Internet »"],
  ["praPcNetwork", "PC cyber « réseau »"],
  ["praLaptop", "PC portable"],
  ["praPhone", "Téléphone mobile"],
];
export const HOST_KINDS = ["Serveur physique", "Serveur IA (GPU)", "Cluster / hyperviseur", "Stockage / sauvegarde"];
const RACK_KINDS = [...HOST_KINDS, "Équipement réseau", "Pare-feu"];

// ---------------------------------------------------------------------
// Champs natifs par type (les champs personnalisés s'ajoutent en paramètres)
// ---------------------------------------------------------------------

export const FIELDS: Record<EntityType, FieldDef[]> = {
  application: [
    // ---- Identité
    { key: "solutionType", label: "Type de solution (un ou plusieurs)", type: "multiselect", options: SOLUTION_TYPES, list: true, group: "Identité", required: true },
    { key: "ownerService", label: "Direction / service propriétaire", type: "ref", refTypes: ["actor"], kinds: ["Direction", "Équipe", "Service"], group: "Identité", required: true },
    { key: "parentSolution", label: "Module de… (facultatif)", type: "ref", refTypes: ["application"], group: "Identité", help: "Ex. un module de l'ERP, un site rattaché à une plateforme" },
    { key: "editor", label: "Éditeur / prestataire", type: "text", group: "Identité" },
    { key: "businessPurpose", label: "À quoi elle sert", type: "textarea", group: "Identité" },
    { key: "status", label: "Statut", type: "select", options: ["En étude", "En développement", "En production", "Dépréciée", "Décommissionnée"], list: true, group: "Identité" },
    { key: "technology", label: "Technologie", type: "text", group: "Identité" },
    // ---- Organisation (DynMap)
    { key: "userServices", label: "Services utilisateurs", type: "refs", refTypes: ["actor"], kinds: ["Direction", "Équipe", "Service"], group: "Organisation" },
    { key: "managedBy", label: "Gérée par", type: "select", options: ["DSI", "Service métier", "Prestataire", "Ne sait pas"], list: true, group: "Organisation" },
    { key: "funding", label: "Payée par", type: "select", options: ["Budget DSI", "Budget du service", "Carte bancaire", "Note de frais", "Refacturée groupe", "Gratuite", "Ne sait pas"], group: "Organisation" },
    { key: "contractEntity", label: "Société titulaire du contrat", type: "ref", refTypes: ["actor"], kinds: ["Société du groupe"], group: "Organisation" },
    { key: "userEntities", label: "Sociétés utilisatrices", type: "refs", refTypes: ["actor"], kinds: ["Société du groupe"], group: "Organisation" },
    // ---- Coût
    { key: "costModel", label: "Modèle de coût", type: "select", options: ["Abonnement", "Licence achetée + maintenance", "Développement interne", "Gratuit"], group: "Coût" , dsiOnly: true },
    { key: "subscriptionAnnual", label: "Abonnement annuel", type: "money", group: "Coût", showIf: { key: "costModel", in: ["Abonnement"] } , dsiOnly: true },
    { key: "licensePurchase", label: "Prix d'achat des licences", type: "money", group: "Coût", showIf: { key: "costModel", in: ["Licence achetée + maintenance"] } , dsiOnly: true },
    { key: "amortizationYears", label: "Amortissement (années)", type: "number", group: "Coût", showIf: { key: "costModel", in: ["Licence achetée + maintenance"] } , dsiOnly: true },
    { key: "maintenanceAnnual", label: "Maintenance annuelle", type: "money", group: "Coût", showIf: { key: "costModel", in: ["Licence achetée + maintenance", "Développement interne"] } , dsiOnly: true },
    { key: "otherAnnualCosts", label: "Autres coûts annuels", type: "money", group: "Coût", help: "Hébergement, prestations, options" , dsiOnly: true },
    { key: "contractEnd", label: "Échéance du contrat", type: "date", group: "Coût" , dsiOnly: true },
    { key: "noticeMonths", label: "Préavis (mois)", type: "number", group: "Coût" , dsiOnly: true },
    { key: "tacitRenewal", label: "Reconduction tacite", type: "bool", group: "Coût" , dsiOnly: true },
    // ---- Licences et utilisateurs
    { key: "licensesTotal", label: "Licences achetées", type: "number", group: "Licences" },
    { key: "licensesAdmin", label: "dont administrateurs", type: "number", group: "Licences" },
    { key: "licensesUser", label: "dont utilisateurs", type: "number", group: "Licences" },
    { key: "licensesReader", label: "dont lecteurs", type: "number", group: "Licences" },
    { key: "realUsersAdmin", label: "Utilisateurs réels administrateurs", type: "number", group: "Licences" },
    { key: "realUsersUser", label: "Utilisateurs réels utilisateurs", type: "number", group: "Licences" },
    { key: "realUsersReader", label: "Utilisateurs réels lecteurs", type: "number", group: "Licences" },
    { key: "usersMeasuredAt", label: "Mesuré le", type: "date", group: "Licences" },
    // ---- Hébergement et PRA
    { key: "hosting", label: "Hébergement", type: "select", options: ["On-premise", "SaaS", "Cloud IaaS", "Hybride", "Poste de travail / fichier"], list: true, group: "Hébergement & PRA", required: true },
    { key: "hostProvider", label: "Hébergeur", type: "text", group: "Hébergement & PRA" },
    { key: "dataLocation", label: "Localisation des données", type: "select", options: ["France", "UE", "Hors UE", "Inconnue"], group: "Hébergement & PRA" },
    { key: "outageImpact", label: "Impact d'une coupure", type: "textarea", group: "Hébergement & PRA" },
    { key: "pra", label: "PRA (description)", type: "textarea", group: "Hébergement & PRA" },
    { key: "rto", label: "RTO / DIMA (h)", type: "number", group: "Hébergement & PRA", help: "Durée d'interruption maximale admissible" },
    { key: "rpo", label: "RPO / PDMA (h)", type: "number", group: "Hébergement & PRA", help: "Perte de données maximale admissible" },
    { key: "backup", label: "Sauvegarde en place", type: "bool", group: "Hébergement & PRA" },
    { key: "lastPraTest", label: "Dernier test du PRA", type: "date", group: "Hébergement & PRA" },
    // ---- Dépendance : la criticité est la seule mesure de l'importance d'un outil
    { key: "criticality", label: "Criticité", type: "select", options: CRITICALITY, list: true, group: "Dépendance" },
    { key: "degradedMode", label: "Mode dégradé possible", type: "textarea", group: "Dépendance" },
    { key: "regulatory", label: "Obligation réglementaire liée", type: "textarea", group: "Dépendance" },
    // ---- Marché
    { key: "vendorMonopoly", label: "Éditeur en monopole", type: "bool", group: "Marché" },
    { key: "vendorRisk", label: "Risque éditeur (pérennité)", type: "select", options: ["Faible", "Moyen", "Élevé"], group: "Marché" },
    { key: "alternatives", label: "Solutions de rechange", type: "alternatives", group: "Marché" },
    { key: "marketWatch", label: "Veille du marché", type: "textarea", group: "Marché", dsiOnly: true },
    // ---- Reprise
    { key: "takeover", label: "Reprise possible", type: "select", options: TAKEOVER, group: "Reprise" },
    { key: "takeoverSkills", label: "Compétences nécessaires", type: "text", group: "Reprise" },
    { key: "codeOwnership", label: "Propriété du code", type: "select", options: ["Éditeur", "Dyneff", "Prestataire", "Open source", "Partagée"], group: "Reprise" },
    { key: "dataExport", label: "Export des données (format)", type: "text", group: "Reprise" },
    { key: "reversibility", label: "Clause de réversibilité", type: "bool", group: "Reprise" },
    // ---- Contrat
    { key: "contractUrl", label: "Contrat (SharePoint ou \\serveur\\partage)", type: "url", group: "Contrat" , dsiOnly: true },
    { key: "contractRef", label: "Référence du contrat", type: "text", group: "Contrat" , dsiOnly: true },
    { key: "vendorContact", label: "Interlocuteur éditeur", type: "text", group: "Contrat" , dsiOnly: true },
    { key: "vendorEmail", label: "E-mail de l'interlocuteur", type: "text", group: "Contrat" , dsiOnly: true },
    { key: "vendorPhone", label: "Téléphone de l'interlocuteur", type: "text", group: "Contrat" , dsiOnly: true },
    // ---- Sécurité et conformité
    { key: "auth", label: "Authentification", type: "select", options: ["SSO Entra ID", "Active Directory (LDAP)", "Comptes locaux", "Mixte"], group: "Sécurité" },
    { key: "mfa", label: "MFA activée", type: "bool", group: "Sécurité" },
    { key: "d", label: "Disponibilité (D)", type: "select", options: DIC, group: "Sécurité" },
    { key: "i", label: "Intégrité (I)", type: "select", options: DIC, group: "Sécurité" },
    { key: "c", label: "Confidentialité (C)", type: "select", options: DIC, group: "Sécurité" },
    { key: "nis2", label: "Périmètre NIS 2", type: "bool", group: "Sécurité" },
    { key: "goLive", label: "Mise en service", type: "date", group: "Cycle de vie" },
    { key: "decommission", label: "Décommissionnement prévu", type: "date", group: "Cycle de vie" },
    { key: "links", label: "Lien production", type: "url", group: "Liens" },
    { key: "testUrl", label: "Lien test", type: "url", group: "Liens" },
    { key: "doc", label: "Documentation (DynAcademy)", type: "url", group: "Liens" },
  ],
  process: [
    { key: "level", label: "Niveau", type: "select", options: ["Processus", "Activité", "Tâche"], list: true, group: "Général" },
    { key: "parent", label: "Processus parent", type: "ref", refTypes: ["process"], list: true, group: "Général" },
    { key: "next", label: "Étape suivante", type: "ref", refTypes: ["process"], group: "Général" },
    { key: "criticality", label: "Criticité", type: "select", options: CRITICALITY, list: true, group: "Général" },
    { key: "rto", label: "DIMA (h)", type: "number", list: true, group: "Continuité", help: "Délai de reprise exigé (BIA)" },
    { key: "entity", label: "Entité / filiale", type: "select", options: ["France", "Espagne", "Groupe"], group: "Général" },
  ],
  infra: [
    { key: "kind", label: "Type", type: "select", options: ["Serveur physique", "Serveur IA (GPU)", "Machine virtuelle", "Cluster / hyperviseur", "Base de données", "Middleware / ETL", "Équipement réseau", "Pare-feu", "Service cloud", "Stockage / sauvegarde", "Annuaire", "Terminal / IoT"], list: true, group: "Général" },
    { key: "env", label: "Environnement", type: "select", options: ENVIRONMENTS, list: true, group: "Général" },
    { key: "status", label: "Statut", type: "select", options: ["Actif", "Maintenance", "Décommissionné"], list: true, group: "Général" },
    { key: "hostname", label: "Nom d'hôte / FQDN", type: "text", group: "Technique" },
    { key: "ip", label: "Adresse IP", type: "text", group: "Technique" },
    { key: "os", label: "OS / version", type: "text", list: true, group: "Technique" },
    { key: "eos", label: "Fin de support éditeur", type: "date", group: "Technique" },
    { key: "exposed", label: "Exposé Internet", type: "bool", group: "Sécurité" },
    { key: "criticality", label: "Criticité", type: "select", options: CRITICALITY, group: "Général" },
    // ---- Capacité (serveurs physiques, clusters, baies)
    { key: "cpuCores", label: "Cœurs physiques", type: "number", group: "Capacité", showIf: { key: "kind", in: HOST_KINDS } },
    { key: "ramGb", label: "Mémoire (Go)", type: "number", group: "Capacité", showIf: { key: "kind", in: HOST_KINDS } },
    { key: "storageGb", label: "Stockage (Go)", type: "number", group: "Capacité", showIf: { key: "kind", in: HOST_KINDS } },
    { key: "cpuOvercommit", label: "Surallocation CPU admise", type: "number", group: "Capacité", showIf: { key: "kind", in: HOST_KINDS } },
    // ---- Ressources allouées (machines virtuelles)
    { key: "host", label: "Hébergée sur", type: "ref", refTypes: ["infra"], kinds: HOST_KINDS, group: "Ressources allouées", showIf: { key: "kind", in: ["Machine virtuelle"] } },
    { key: "vcpu", label: "vCPU alloués", type: "number", group: "Ressources allouées", showIf: { key: "kind", in: ["Machine virtuelle"] } },
    { key: "vramGb", label: "Mémoire allouée (Go)", type: "number", group: "Ressources allouées", showIf: { key: "kind", in: ["Machine virtuelle"] } },
    { key: "vdiskGb", label: "Disque alloué (Go)", type: "number", group: "Ressources allouées", showIf: { key: "kind", in: ["Machine virtuelle"] } },
    { key: "hardwareType", label: "Type de matériel", type: "text", group: "Général", showIf: { key: "kind", in: RACK_KINDS }, help: "Type du catalogue choisi à l'ajout (ex. Serveur IA, Switch)" },
    { key: "gpuModel", label: "Cartes graphiques", type: "text", group: "Capacité", showIf: { key: "kind", in: ["Serveur IA (GPU)"] }, help: "Nombre et modèle, ex. 4 × NVIDIA L40S" },
    { key: "gpuMemGb", label: "Mémoire GPU totale (Go)", type: "number", group: "Capacité", showIf: { key: "kind", in: ["Serveur IA (GPU)"] } },
    { key: "location", label: "Emplacement (salle, baie, U)", type: "text", group: "Capacité", showIf: { key: "kind", in: RACK_KINDS }, help: "Ex. DC1 · baie B3 · U12" },
    { key: "adminIp", label: "IP d'administration (iDRAC, iLO)", type: "text", group: "Technique", showIf: { key: "kind", in: HOST_KINDS } },
    // ---- Matériel et garantie
    { key: "inventoryNumber", label: "Numéro d'inventaire Dyneff", type: "text", group: "Matériel et garantie", showIf: { key: "kind", in: RACK_KINDS } },
    { key: "model", label: "Modèle", type: "text", group: "Matériel et garantie", showIf: { key: "kind", in: RACK_KINDS } },
    { key: "purchaseDate", label: "Date d'achat", type: "date", group: "Matériel et garantie", showIf: { key: "kind", in: RACK_KINDS } },
    { key: "serial", label: "Numéro de série", type: "text", group: "Matériel et garantie", showIf: { key: "kind", in: RACK_KINDS } },
    { key: "warrantyEnd", label: "Fin de garantie", type: "date", group: "Matériel et garantie", showIf: { key: "kind", in: RACK_KINDS } },
    { key: "warrantyContract", label: "Contrat de garantie / support", type: "url", group: "Matériel et garantie", showIf: { key: "kind", in: RACK_KINDS } },
  ],
  data: [
    { key: "category", label: "Catégorie", type: "select", options: ["Personnelle", "Sensible (art. 9 / bancaire)", "Financière", "Commerciale", "Technique", "Opérationnelle"], list: true, group: "Général" },
    { key: "classification", label: "Classification", type: "select", options: ["Public", "Interne", "Confidentiel", "Restreint"], list: true, group: "Général" },
    { key: "personal", label: "Donnée personnelle (RGPD)", type: "bool", list: true, group: "RGPD" },
    { key: "format", label: "Format", type: "text", group: "Général" },
    { key: "retention", label: "Durée de conservation", type: "text", group: "RGPD" },
    { key: "treatment", label: "Traitement (registre)", type: "text", group: "RGPD" },
  ],
  flow: [
    { key: "source", label: "Source", type: "ref", refTypes: ["application", "infra"], list: true, group: "Général" },
    { key: "target", label: "Destination", type: "ref", refTypes: ["application", "infra"], list: true, group: "Général" },
    { key: "via", label: "Via (middleware)", type: "ref", refTypes: ["infra"], group: "Général" },
    { key: "protocol", label: "Protocole", type: "select", options: ["HTTPS", "SFTP", "SQL", "LDAPS", "LDAP", "SMB", "AMQP", "MQTT", "TCP", "ISO 8583", "Fichier"], list: true, group: "Technique" },
    { key: "port", label: "Port", type: "number", group: "Technique" },
    { key: "flowType", label: "Type de flux", type: "select", options: ["API synchrone", "Batch / fichier", "Message asynchrone", "Lien base de données", "Réplication"], group: "Technique" },
    { key: "frequency", label: "Fréquence", type: "select", options: ["Temps réel", "Horaire", "Quotidienne", "Mensuelle", "À la demande"], list: true, group: "Technique" },
    { key: "encrypted", label: "Chiffré", type: "bool", list: true, group: "Sécurité" },
    { key: "data", label: "Données transportées", type: "refs", refTypes: ["data"], group: "Données" },
    { key: "status", label: "Statut", type: "select", options: ["Actif", "Déprécié", "Décommissionné"], group: "Général" },
    { key: "qualified", label: "Qualifié (données renseignées)", type: "bool", group: "Général" },
  ],
  actor: [
    { key: "kind", label: "Type", type: "select", options: ["Direction", "Équipe", "Service", "Personne", "Société du groupe"], list: true, group: "Général" },
    { key: "parent", label: "Rattachement", type: "ref", refTypes: ["actor"], list: true, group: "Général" },
    { key: "email", label: "E-mail", type: "text", group: "Contact" },
    { key: "phone", label: "Téléphone", type: "text", group: "Contact" },
    { key: "registration", label: "Immatriculation (RCS / CIF)", type: "text", group: "Société du groupe", showIf: { key: "kind", in: ["Société du groupe"] } },
    { key: "country", label: "Pays", type: "text", group: "Société du groupe", showIf: { key: "kind", in: ["Société du groupe"] } },
    { key: "ownership", label: "Détention (%)", type: "number", group: "Société du groupe", showIf: { key: "kind", in: ["Société du groupe"] } },
    { key: "consolidation", label: "Consolidation", type: "select", options: ["Holding", "Intégration globale", "Mise en équivalence"], group: "Société du groupe", showIf: { key: "kind", in: ["Société du groupe"] } },
  ],
  site: [
    { key: "kind", label: "Type de site", type: "select", options: ["Siège", "Datacenter", "Dépôt pétrolier", "Station-service", "Agence", "Cloud"], list: true, group: "Général" },
    { key: "city", label: "Ville", type: "text", list: true, group: "Général" },
    { key: "country", label: "Pays", type: "select", options: ["France", "Espagne", "UE"], list: true, group: "Général" },
    { key: "count", label: "Nombre d'implantations", type: "number", group: "Général", help: "Pour un site « modèle » représentant un réseau (ex. stations)" },
    { key: "praPcInternet", label: "PC cyber « Internet » nécessaires", type: "number", group: "Besoins en cas de PRA" },
    { key: "praPcNetwork", label: "PC cyber « réseau » nécessaires", type: "number", group: "Besoins en cas de PRA" },
    { key: "praLaptop", label: "PC portables nécessaires", type: "number", group: "Besoins en cas de PRA" },
    { key: "praPhone", label: "Téléphones nécessaires", type: "number", group: "Besoins en cas de PRA" },
  ],
  vendor: [
    { key: "services", label: "Prestations", type: "textarea", group: "Général" },
    { key: "criticality", label: "Criticité", type: "select", options: CRITICALITY, list: true, group: "Général" },
    { key: "access", label: "Accès au SI", type: "select", options: ["Aucun", "Accès distant ponctuel", "Accès permanent", "Hébergeur / infogérant"], list: true, group: "Sécurité" },
    { key: "contractEnd", label: "Fin de contrat", type: "date", list: true, group: "Contrat" },
    { key: "certifs", label: "Certifications", type: "multiselect", options: ["ISO 27001", "SecNumCloud", "HDS", "SOC 2", "PCI DSS"], group: "Sécurité" },
    { key: "country", label: "Pays", type: "text", group: "Général" },
  ],
  risk: [
    { key: "targets", label: "Actifs concernés", type: "refs", refTypes: ["application", "infra", "process", "data", "vendor", "site"], group: "Général" },
    { key: "likelihood", label: "Vraisemblance (1-4)", type: "number", list: true, group: "Évaluation" },
    { key: "impact", label: "Gravité (1-4)", type: "number", list: true, group: "Évaluation" },
    { key: "treatment", label: "Traitement", type: "select", options: ["Réduire", "Accepter", "Transférer", "Éviter"], list: true, group: "Traitement" },
    { key: "controls", label: "Moyens de maîtrise", type: "textarea", group: "Traitement", help: "Une mesure par ligne. Préfixer par [x] si en place." },
    { key: "residual", label: "Risque résiduel", type: "select", options: ["Faible", "Modéré", "Élevé", "Critique"], list: true, group: "Traitement" },
    { key: "owner", label: "Propriétaire", type: "ref", refTypes: ["actor"], group: "Traitement" },
  ],
  device: [
    { key: "kind", label: "Type de matériel", type: "select", options: DEVICE_KINDS, list: true, group: "Général", required: true },
    { key: "status", label: "État", type: "select", options: DEVICE_STATUS, list: true, group: "Général", required: true },
    { key: "site", label: "Site", type: "ref", refTypes: ["site"], list: true, group: "Général" },
    { key: "serial", label: "Numéro de série", type: "text", group: "Général" },
    { key: "quantity", label: "Quantité (lot)", type: "number", list: true, group: "Général" },
    { key: "assignedTo", label: "Attribué à", type: "text", list: true, group: "Attribution", showIf: { key: "status", in: ["Attribué"] } },
    { key: "assignedArrival", label: "Arrivée liée", type: "ref", refTypes: ["arrival"], group: "Attribution", showIf: { key: "status", in: ["Attribué"] } },
    // ---- Questions propres au type (catalogue)
    { key: "hostname", label: "Nom réseau du poste", type: "text", group: "Poste de travail", qsets: ["poste"] },
    { key: "os", label: "Système", type: "select", options: ["Windows 11", "Windows 10", "Linux", "macOS", "Autre"], group: "Poste de travail", qsets: ["poste"] },
    { key: "bitlocker", label: "Disque chiffré (BitLocker)", type: "bool", group: "Poste de travail", qsets: ["poste"] },
    { key: "phoneNumber", label: "Numéro de ligne", type: "text", group: "Ligne et sécurité", qsets: ["mobile"] },
    { key: "carrier", label: "Opérateur", type: "select", options: ["Orange", "SFR", "Bouygues Telecom", "Free", "Autre"], group: "Ligne et sécurité", qsets: ["mobile"] },
    { key: "imei", label: "IMEI", type: "text", group: "Ligne et sécurité", qsets: ["mobile"] },
    { key: "mdm", label: "Enrôlé dans Intune", type: "bool", group: "Ligne et sécurité", qsets: ["mobile"] },
    { key: "ip", label: "Adresse IP", type: "text", group: "Réseau", qsets: ["reseau", "terrain", "bureau"] },
    { key: "ports", label: "Nombre de ports", type: "number", group: "Réseau", qsets: ["reseau"] },
    { key: "firmware", label: "Version du logiciel", type: "text", group: "Réseau", qsets: ["reseau"] },
    { key: "eos", label: "Fin de support du constructeur", type: "date", group: "Réseau", qsets: ["reseau"] },
    { key: "monetics", label: "Contrat monétique", type: "text", group: "Station", qsets: ["terrain"] },
    { key: "rentalContract", label: "Contrat de location", type: "text", group: "Bureau", qsets: ["bureau"] },
    // ---- Détails facultatifs (repliés dans le formulaire guidé)
    { key: "inventoryNumber", label: "Numéro d'inventaire Dyneff", type: "text", group: "Achat et garantie", details: true },
    { key: "model", label: "Modèle", type: "text", group: "Achat et garantie", details: true },
    { key: "supplier", label: "Fournisseur", type: "text", group: "Achat et garantie", details: true },
    { key: "purchaseDate", label: "Date d'achat", type: "date", group: "Achat et garantie", details: true },
    { key: "purchasePrice", label: "Prix d'achat", type: "money", group: "Achat et garantie", details: true, dsiOnly: true },
    { key: "warrantyEnd", label: "Fin de garantie", type: "date", group: "Achat et garantie", details: true },
    { key: "renewalDate", label: "Renouvellement prévu", type: "date", group: "Achat et garantie", details: true },
    { key: "reformDate", label: "Réformé le", type: "date", group: "Réforme", showIf: { key: "status", in: ["Réformé"] } },
    { key: "reformReason", label: "Raison", type: "select", options: ["Fin de vie, recyclé", "Casse", "Vol ou perte", "Revendu", "Donné"], group: "Réforme", showIf: { key: "status", in: ["Réformé"] } },
  ],
  profile: [
    { key: "devices", label: "Matériel à fournir", type: "multiselect", options: DEVICE_KINDS, list: true, group: "Équipement" },
    { key: "applications", label: "Accès aux solutions", type: "refs", refTypes: ["application"], group: "Équipement" },
    { key: "otherAccess", label: "Autres choses à préparer", type: "textarea", group: "Équipement" },
    { key: "handlers", label: "Qui s'en occupe", type: "handlers", group: "Qui s'en occupe" },
    { key: "silaeJobs", label: "Emplois Silae correspondants", type: "text", group: "Reconnaissance dans Silae" },
    // Anciens champs, repris dans « Qui s'en occupe » (gardés pour les fiches pas encore rouvertes)
    { key: "handlerDevices", label: "Qui prépare le matériel", type: "text", group: "Qui s'en occupe", hidden: true },
    { key: "handlerDevicesEmail", label: "E-mail (matériel)", type: "text", group: "Qui s'en occupe", hidden: true },
    { key: "handlerPhone", label: "Qui fournit le téléphone", type: "text", group: "Qui s'en occupe", hidden: true },
    { key: "handlerPhoneEmail", label: "E-mail (téléphone)", type: "text", group: "Qui s'en occupe", hidden: true },
    { key: "handlerAccounts", label: "Qui ouvre les comptes et accès", type: "text", group: "Qui s'en occupe", hidden: true },
    { key: "handlerAccountsEmail", label: "E-mail (comptes)", type: "text", group: "Qui s'en occupe", hidden: true },
  ],
  arrival: [
    { key: "startDate", label: "Date d'arrivée", type: "date", list: true, group: "Arrivée", required: true },
    { key: "profile", label: "Profil de poste", type: "ref", refTypes: ["profile"], list: true, group: "Arrivée", required: true },
    { key: "job", label: "Emploi (Silae)", type: "text", group: "Arrivée", showIf: { key: "origin", in: ["Import Silae"] } },
    { key: "team", label: "Direction / équipe", type: "ref", refTypes: ["actor"], kinds: ["Direction", "Équipe", "Service"], group: "Arrivée" },
    { key: "site", label: "Site", type: "ref", refTypes: ["site"], group: "Arrivée" },
    { key: "manager", label: "Responsable (manager)", type: "text", group: "Arrivée" },
    { key: "origin", label: "Origine", type: "select", options: ["Saisie", "Import Silae"], group: "Arrivée", hidden: true },
    { key: "status", label: "Avancement", type: "select", options: ["À préparer", "En cours", "Prêt", "Arrivé", "Annulé"], list: true, group: "Arrivée", hidden: true },
    { key: "notes", label: "Remarques", type: "textarea", group: "Remarques" },
    { key: "done", label: "Tâches faites", type: "multiselect", options: [], group: "Suivi", hidden: true },
  ],
};

// ---------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------

export interface RelationMeta {
  label: string;
  inverse: string;
  from: EntityType[];
  to: EntityType[];
  roles?: string[];
}

export const RELATIONS: Record<RelationKind, RelationMeta> = {
  supports: { label: "supporte", inverse: "s'appuie sur", from: ["application"], to: ["process"] },
  hosted_on: { label: "hébergé sur", inverse: "héberge", from: ["application", "infra"], to: ["infra"] },
  depends_on: { label: "dépend de", inverse: "utilisé par", from: ["application"], to: ["application", "infra"] },
  uses_data: { label: "manipule", inverse: "manipulée par", from: ["application"], to: ["data"], roles: ["Producteur", "Consommateur", "Stockage"] },
  located_at: { label: "situé à", inverse: "accueille", from: ["infra"], to: ["site"] },
  responsible: {
    label: "intervient sur",
    inverse: "acteurs",
    from: ["actor"],
    to: ["application", "process", "infra", "data", "site", "vendor"],
    roles: ["Propriétaire technique", "Exploitation", "Support", "Référent sécurité", "DPO", "Référent métier"],
  },
  provided_by: { label: "fourni par", inverse: "fournit", from: ["application", "infra"], to: ["vendor"] },
};

export const VENDOR_QUESTIONS = [
  { id: "q1", theme: "Gouvernance", text: "Disposez-vous d'une PSSI validée par la direction et revue depuis moins de 12 mois ?" },
  { id: "q2", theme: "Gouvernance", text: "Êtes-vous certifié ISO 27001 (ou équivalent) sur le périmètre de la prestation ?" },
  { id: "q3", theme: "Accès", text: "Les accès de vos intervenants à notre SI sont-ils nominatifs et protégés par MFA ?" },
  { id: "q4", theme: "Incidents", text: "Vous engagez-vous à notifier tout incident de sécurité nous concernant sous 24 h ?" },
  { id: "q5", theme: "Continuité", text: "Disposez-vous d'un PCA/PRA testé au cours des 12 derniers mois ?" },
  { id: "q6", theme: "Vulnérabilités", text: "Appliquez-vous les correctifs critiques sous 15 jours et réalisez-vous des tests d'intrusion ?" },
  { id: "q7", theme: "Données", text: "Nos données sont-elles hébergées dans l'UE et chiffrées au repos et en transit ?" },
  { id: "q8", theme: "Sous-traitance", text: "Vos sous-traitants de rang 2 sont-ils identifiés et soumis aux mêmes exigences ?" },
  { id: "q9", theme: "Réversibilité", text: "Une clause de réversibilité et de restitution des données est-elle prévue au contrat ?" },
  { id: "q10", theme: "Sensibilisation", text: "Vos équipes suivent-elles une sensibilisation cybersécurité annuelle ?" },
];

export function fieldsFor(type: EntityType, custom?: FieldDef[]): FieldDef[] {
  // Les types de matériel viennent du catalogue, modifiable par les administrateurs
  const kinds = deviceKinds();
  DEVICE_KINDS.splice(0, DEVICE_KINDS.length, ...kinds);
  return [
    ...FIELDS[type].map((d) => ({ ...d, ...(d.options === DEVICE_KINDS ? { options: kinds } : {}), help: helpFor(type, d.key) || d.help })),
    ...(custom || []).map((c) => ({ ...c, custom: true })),
  ];
}

export function riskScore(f: Record<string, any>): number {
  return (Number(f.likelihood) || 0) * (Number(f.impact) || 0);
}

/** Champ affiché pour cette fiche : conditions sur un autre champ, et questions propres au type de matériel */
export const fieldVisible = (d: FieldDef, f: Record<string, any>) =>
  !d.hidden && (!d.showIf || d.showIf.in.includes(f[d.showIf.key])) && (!d.qsets || d.qsets.includes(questionsOf(f.kind)));
