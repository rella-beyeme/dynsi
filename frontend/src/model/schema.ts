import { helpFor } from "./help";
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
export const SOLUTION_TYPES = ["Logiciel / progiciel", "SaaS", "Plateforme / middleware", "Service managé", "Développement interne", "Site web", "Fichier Excel / Access critique", "No-code", "IA", "Matériel métier", "Autre"];

// ---------------------------------------------------------------------
// Champs natifs par type (les champs personnalisés s'ajoutent en paramètres)
// ---------------------------------------------------------------------

export const FIELDS: Record<EntityType, FieldDef[]> = {
  application: [
    // ---- Identité
    { key: "solutionType", label: "Type de solution", type: "select", options: SOLUTION_TYPES, list: true, group: "Identité", required: true },
    { key: "parentSolution", label: "Module de… (facultatif)", type: "ref", refTypes: ["application"], group: "Identité", help: "Ex. un module de l'ERP, un site rattaché à une plateforme" },
    { key: "editor", label: "Éditeur / prestataire", type: "text", group: "Identité" },
    { key: "businessPurpose", label: "À quoi elle sert", type: "textarea", group: "Identité" },
    { key: "status", label: "Statut", type: "select", options: ["En étude", "En développement", "En production", "Dépréciée", "Décommissionnée"], list: true, group: "Identité" },
    { key: "criticality", label: "Criticité", type: "select", options: CRITICALITY, list: true, group: "Identité" },
    { key: "domain", label: "Domaine fonctionnel", type: "select", options: ["Réseau stations", "Fioul & livraison", "Cartes carburant B2B", "Logistique & dépôts", "GazElec", "Finance", "RH", "Commercial", "Marketing & web", "Socle IT", "Sécurité", "Data & BI"], group: "Identité" },
    { key: "technology", label: "Technologie", type: "text", group: "Identité" },
    // ---- Organisation (DynMap)
    { key: "ownerService", label: "Service propriétaire", type: "ref", refTypes: ["actor"], kinds: ["Direction", "Équipe", "Service"], group: "Organisation", required: true },
    { key: "userServices", label: "Services utilisateurs", type: "refs", refTypes: ["actor"], kinds: ["Direction", "Équipe", "Service"], group: "Organisation" },
    { key: "managedBy", label: "Gérée par", type: "select", options: ["DSI", "Service métier", "Prestataire", "Ne sait pas"], list: true, group: "Organisation" },
    { key: "funding", label: "Payée par", type: "select", options: ["Budget DSI", "Budget du service", "Carte bancaire", "Note de frais", "Refacturée groupe", "Gratuite", "Ne sait pas"], group: "Organisation" },
    { key: "contractEntity", label: "Société titulaire du contrat", type: "ref", refTypes: ["actor"], kinds: ["Société du groupe"], group: "Organisation" },
    { key: "userEntities", label: "Sociétés utilisatrices", type: "refs", refTypes: ["actor"], kinds: ["Société du groupe"], group: "Organisation" },
    // ---- Coût
    { key: "costModel", label: "Modèle de coût", type: "select", options: ["Abonnement", "Licence achetée + maintenance", "Développement interne", "Gratuit"], group: "Coût" },
    { key: "subscriptionAnnual", label: "Abonnement annuel", type: "money", group: "Coût", showIf: { key: "costModel", in: ["Abonnement"] } },
    { key: "licensePurchase", label: "Prix d'achat des licences", type: "money", group: "Coût", showIf: { key: "costModel", in: ["Licence achetée + maintenance"] } },
    { key: "amortizationYears", label: "Amortissement (années)", type: "number", group: "Coût", showIf: { key: "costModel", in: ["Licence achetée + maintenance"] } },
    { key: "maintenanceAnnual", label: "Maintenance annuelle", type: "money", group: "Coût", showIf: { key: "costModel", in: ["Licence achetée + maintenance", "Développement interne"] } },
    { key: "otherAnnualCosts", label: "Autres coûts annuels", type: "money", group: "Coût", help: "Hébergement, prestations, options" },
    { key: "contractEnd", label: "Échéance du contrat", type: "date", group: "Coût" },
    { key: "noticeMonths", label: "Préavis (mois)", type: "number", group: "Coût" },
    { key: "tacitRenewal", label: "Reconduction tacite", type: "bool", group: "Coût" },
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
    // ---- Dépendance
    { key: "dependency", label: "Niveau de dépendance", type: "select", options: ["Faible", "Moyenne", "Forte"], list: true, group: "Dépendance" },
    { key: "canWorkWithout", label: "Peut-on travailler sans ?", type: "select", options: ["Oui", "Partiellement", "Non"], group: "Dépendance" },
    { key: "degradedMode", label: "Mode dégradé possible", type: "textarea", group: "Dépendance" },
    { key: "maxOutage", label: "Arrêt supportable", type: "text", group: "Dépendance", help: "Ex. « 2 jours »" },
    { key: "regulatory", label: "Obligation réglementaire liée", type: "textarea", group: "Dépendance" },
    // ---- Marché
    { key: "vendorMonopoly", label: "Éditeur en monopole", type: "bool", group: "Marché" },
    { key: "knownAlternatives", label: "Alternatives connues", type: "textarea", group: "Marché" },
    { key: "vendorRisk", label: "Risque éditeur (pérennité)", type: "select", options: ["Faible", "Moyen", "Élevé"], group: "Marché" },
    { key: "alternatives", label: "Solutions de rechange", type: "alternatives", group: "Marché" },
    // ---- Reprise
    { key: "takeover", label: "Reprise possible", type: "select", options: ["Interne", "Prestataire", "Les deux", "Impossible"], group: "Reprise" },
    { key: "takeoverSkills", label: "Compétences nécessaires", type: "text", group: "Reprise" },
    { key: "codeOwnership", label: "Propriété du code", type: "select", options: ["Éditeur", "Dyneff", "Prestataire", "Open source", "Partagée"], group: "Reprise" },
    { key: "dataExport", label: "Export des données (format)", type: "text", group: "Reprise" },
    { key: "reversibility", label: "Clause de réversibilité", type: "bool", group: "Reprise" },
    { key: "sourceEscrow", label: "Code source sous séquestre", type: "bool", group: "Reprise" },
    // ---- Contrat
    { key: "contractUrl", label: "Contrat (SharePoint ou \\serveur\\partage)", type: "url", group: "Contrat" },
    { key: "contractRef", label: "Référence du contrat", type: "text", group: "Contrat" },
    { key: "vendorContact", label: "Interlocuteur éditeur", type: "text", group: "Contrat" },
    { key: "vendorEmail", label: "E-mail de l'interlocuteur", type: "text", group: "Contrat" },
    { key: "vendorPhone", label: "Téléphone de l'interlocuteur", type: "text", group: "Contrat" },
    // ---- Sécurité et conformité
    { key: "auth", label: "Authentification", type: "select", options: ["SSO Entra ID", "Active Directory (LDAP)", "Comptes locaux", "Mixte"], group: "Sécurité" },
    { key: "mfa", label: "MFA activée", type: "bool", group: "Sécurité" },
    { key: "d", label: "Disponibilité (D)", type: "select", options: DIC, group: "Sécurité" },
    { key: "i", label: "Intégrité (I)", type: "select", options: DIC, group: "Sécurité" },
    { key: "c", label: "Confidentialité (C)", type: "select", options: DIC, group: "Sécurité" },
    { key: "nis2", label: "Périmètre NIS 2", type: "bool", group: "Sécurité" },
    { key: "goLive", label: "Mise en service", type: "date", group: "Cycle de vie" },
    { key: "decommission", label: "Décommissionnement prévu", type: "date", group: "Cycle de vie" },
    { key: "links", label: "URL (prod)", type: "url", group: "Liens" },
    { key: "doc", label: "Documentation (GED)", type: "url", group: "Liens" },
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
    { key: "kind", label: "Type", type: "select", options: ["Serveur physique", "Machine virtuelle", "Cluster / hyperviseur", "Base de données", "Middleware / ETL", "Équipement réseau", "Pare-feu", "Service cloud", "Stockage / sauvegarde", "Annuaire", "Terminal / IoT"], list: true, group: "Général" },
    { key: "env", label: "Environnement", type: "select", options: ENVIRONMENTS, list: true, group: "Général" },
    { key: "status", label: "Statut", type: "select", options: ["Actif", "Maintenance", "Décommissionné"], list: true, group: "Général" },
    { key: "hostname", label: "Nom d'hôte / FQDN", type: "text", group: "Technique" },
    { key: "ip", label: "Adresse IP", type: "text", group: "Technique" },
    { key: "os", label: "OS / version", type: "text", list: true, group: "Technique" },
    { key: "eos", label: "Fin de support éditeur", type: "date", group: "Technique" },
    { key: "exposed", label: "Exposé Internet", type: "bool", group: "Sécurité" },
    { key: "criticality", label: "Criticité", type: "select", options: CRITICALITY, group: "Général" },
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
  return [...FIELDS[type].map((d) => ({ ...d, help: helpFor(type, d.key) || d.help })), ...(custom || []).map((c) => ({ ...c, custom: true }))];
}

export function riskScore(f: Record<string, any>): number {
  return (Number(f.likelihood) || 0) * (Number(f.impact) || 0);
}
