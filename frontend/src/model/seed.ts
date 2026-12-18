// =====================================================================
// Jeu de données de démonstration — ENTIÈREMENT FICTIF
// Il illustre un distributeur d'énergie (stations-service, fioul,
// cartes carburant, dépôts, filiale Espagne). Aucune donnée réelle.
// =====================================================================
import type { DB, Entity, EntityType, Relation, RelationKind, DiscoveryItem, Assessment } from "./types";
import { orgEntities, dirId, teamId, companyId, applyOrgRef } from "./org";
import { atlasModelDiagrams } from "./atlasModels";

const NOW = "2026-11-20T09:00:00.000Z";
const entities: Record<string, Entity> = {};
const relations: Relation[] = [];
let rid = 0;

function E(id: string, type: EntityType, name: string, f: Record<string, any> = {}, extra: Partial<Entity> = {}) {
  entities[id] = { id, type, name, f, createdAt: NOW, updatedAt: NOW, source: "manuel", ...extra };
}
function R(kind: RelationKind, from: string, to: string, role?: string) {
  relations.push({ id: `rel-${++rid}`, kind, from: M(from), to: M(to), role });
}

// ---------------- Sites ----------------
E("site-siege", "site", "Siège – Montpellier", { kind: "Siège", city: "Montpellier", country: "France" });
E("site-dc1", "site", "Datacenter principal DC1", { kind: "Datacenter", city: "Montpellier", country: "France" });
E("site-dc2", "site", "Salle de secours DC2", { kind: "Datacenter", city: "Nîmes", country: "France" });
E("site-depot-a", "site", "Dépôt pétrolier A", { kind: "Dépôt pétrolier", city: "Occitanie", country: "France" });
E("site-stations", "site", "Réseau stations-service (modèle)", { kind: "Station-service", country: "France", count: 100 });
E("site-agences", "site", "Réseau agences (modèle)", { kind: "Agence", country: "France" });
E("site-es", "site", "Filiale Espagne – Barcelone", { kind: "Agence", city: "Barcelone", country: "Espagne" });
E("site-azure", "site", "Cloud Azure France Central", { kind: "Cloud", country: "UE" });

// ---------------- Acteurs : organigramme Dyneff (nov. 2026) + sociétés du groupe ----------------
for (const o of orgEntities(NOW)) entities[o.id] = o;
E("act-rssi", "actor", "RSSI", { kind: "Personne", parent: dirId("DSI"), email: "rssi@exemple.fr" });
E("act-dpo", "actor", "DPO", { kind: "Personne", parent: teamId("Juridique"), email: "dpo@exemple.fr" });
/** Anciens identifiants d'acteurs fictifs → organigramme réel */
const ACT: Record<string, string> = {
  "act-dsi": dirId("DSI"),
  "act-infra": teamId("Exploitation"),
  "act-apps": teamId("Développement (DSI)"),
  "act-com": dirId("Commerce"),
  "act-reseau": teamId("Direction Retail"),
  "act-log": teamId("Approvisionnements"),
  "act-fin": dirId("Direction financière"),
  "act-rh": teamId("Ressources humaines"),
  "act-es": dirId("Dyneff Espagne"),
  "act-gerants": teamId("Stations routières"),
};
const M = (id: string) => ACT[id] || id;

// ---------------- Fournisseurs ----------------
E("ven-erp", "vendor", "Intégrateur ERP (TMA)", { services: "Tierce maintenance applicative ERP, montées de version", criticality: "Élevée", access: "Accès permanent", contractEnd: "2027-06-30", certifs: ["ISO 27001"], country: "France" });
E("ven-monetique", "vendor", "Prestataire monétique", { services: "Passerelle de paiement, TPE stations, cartes carburant", criticality: "Vitale", access: "Hébergeur / infogérant", contractEnd: "2028-12-31", certifs: ["PCI DSS", "ISO 27001"], country: "France" });
E("ven-cloud", "vendor", "Hébergeur cloud public", { services: "IaaS / PaaS (région France)", criticality: "Élevée", access: "Hébergeur / infogérant", contractEnd: "2029-01-31", certifs: ["ISO 27001", "SOC 2"], country: "UE" });
E("ven-sirh", "vendor", "Éditeur SIRH SaaS", { services: "Paie, gestion des temps", criticality: "Moyenne", access: "Aucun", contractEnd: "2027-03-31", certifs: ["ISO 27001"], country: "France" });
E("ven-telemesure", "vendor", "Éditeur télémesure cuves", { services: "Jauges connectées, plateforme de télérelève", criticality: "Élevée", access: "Accès distant ponctuel", contractEnd: "2026-12-31", certifs: [], country: "France" });
E("ven-transport", "vendor", "Transporteur partenaire", { services: "Livraison fioul (sous-traitance tournées)", criticality: "Moyenne", access: "Aucun", contractEnd: "2027-09-30", certifs: [], country: "France" });

// ---------------- Processus / activités ----------------
E("pro-vente", "process", "Vendre du carburant en station", { level: "Processus", criticality: "Vitale", rto: 4, entity: "France" });
E("act-encaisser", "process", "Encaisser le client (TPE, cartes)", { level: "Activité", parent: "pro-vente", criticality: "Vitale", rto: 1 });
E("act-prix", "process", "Gérer les prix affichés", { level: "Activité", parent: "pro-vente", criticality: "Élevée", rto: 8 });
E("act-reappro", "process", "Réapprovisionner les cuves", { level: "Activité", parent: "pro-vente", criticality: "Élevée", rto: 24 });
E("pro-fioul", "process", "Livrer le fioul aux particuliers", { level: "Processus", criticality: "Élevée", rto: 24, entity: "France" });
E("act-commande", "process", "Prendre la commande en ligne", { level: "Activité", parent: "pro-fioul", criticality: "Élevée", rto: 8 });
E("act-tournee", "process", "Planifier les tournées", { level: "Activité", parent: "pro-fioul", criticality: "Élevée", rto: 24 });
E("act-livrer", "process", "Livrer et facturer", { level: "Activité", parent: "pro-fioul", criticality: "Moyenne", rto: 48 });
E("pro-cartes", "process", "Gérer les cartes carburant B2B", { level: "Processus", criticality: "Élevée", rto: 8, entity: "Groupe" });
E("act-emettre", "process", "Émettre et bloquer les cartes", { level: "Activité", parent: "pro-cartes", criticality: "Élevée", rto: 4 });
E("act-factcartes", "process", "Facturer les consommations flottes", { level: "Activité", parent: "pro-cartes", criticality: "Moyenne", rto: 72 });
E("pro-depots", "process", "Opérer les dépôts pétroliers", { level: "Processus", criticality: "Vitale", rto: 8, entity: "France" });
E("act-stock", "process", "Gérer les stocks produits", { level: "Activité", parent: "pro-depots", criticality: "Élevée", rto: 8 });
E("pro-support", "process", "Piloter les fonctions support", { level: "Processus", criticality: "Moyenne", rto: 72, entity: "Groupe" });
E("act-compta", "process", "Tenir la comptabilité", { level: "Activité", parent: "pro-support", criticality: "Moyenne", rto: 72 });
E("act-paie", "process", "Produire la paie", { level: "Activité", parent: "pro-support", criticality: "Élevée", rto: 120 });
E("act-iam", "process", "Gérer les identités et les accès", { level: "Activité", parent: "pro-support", criticality: "Vitale", rto: 4 });

// ---------------- Applications ----------------
const app = (id: string, name: string, f: Record<string, any>, code?: string) => E(id, "application", name, { status: "En production", ...f }, { code });
app("app-erp", "ERP Sage X3", { criticality: "Vitale", domain: "Finance", hosting: "On-premise", technology: "Sage X3 / SQL Server", users: 320, auth: "Active Directory (LDAP)", mfa: false, d: DIC4(3), i: DIC4(4), c: DIC4(3), rto: 8, rpo: 4, nis2: true, goLive: "2019-01-07", businessPurpose: "Achats, ventes, stocks, comptabilité générale et analytique" }, "ERP");
app("app-pos", "Caisse & TPE stations", { criticality: "Vitale", domain: "Réseau stations", hosting: "Hybride", technology: "Logiciel de caisse + TPE", users: 450, auth: "Comptes locaux", mfa: false, d: DIC4(4), i: DIC4(4), c: DIC4(3), rto: 1, rpo: 0, nis2: true, businessPurpose: "Encaissement en station, remontée des ventes" }, "POS");
app("app-cartes", "Gestion cartes carburant", { criticality: "Élevée", domain: "Cartes carburant B2B", hosting: "SaaS", technology: "Plateforme du prestataire monétique", users: 40, auth: "SSO Entra ID", mfa: true, d: DIC4(3), i: DIC4(4), c: DIC4(4), rto: 4, rpo: 1, nis2: true, businessPurpose: "Émission, autorisation et facturation des cartes flottes" }, "CARTES");
app("app-prix", "Pricing carburants", { criticality: "Élevée", domain: "Réseau stations", hosting: "On-premise", technology: ".NET / SQL Server", users: 12, auth: "Active Directory (LDAP)", mfa: false, d: DIC4(3), i: DIC4(4), c: DIC4(2), rto: 8, rpo: 4, nis2: true }, "PRICING");
app("app-telemesure", "Télémesure des cuves", { criticality: "Élevée", domain: "Réseau stations", hosting: "Cloud IaaS", technology: "Plateforme IoT éditeur + PostgreSQL", users: 25, auth: "Comptes locaux", mfa: false, d: DIC4(3), i: DIC4(3), c: DIC4(2), rto: 24, rpo: 12, nis2: true }, "TLM");
app("app-fioul", "Portail clients fioul", { criticality: "Élevée", domain: "Fioul & livraison", hosting: "On-premise", technology: "PHP / MySQL", users: 25000, auth: "Comptes locaux", mfa: false, d: DIC4(3), i: DIC4(3), c: DIC4(3), rto: 8, rpo: 4, nis2: true, links: "https://commande.exemple.fr" }, "FIOUL");
app("app-tms", "Planification des tournées (TMS)", { criticality: "Élevée", domain: "Fioul & livraison", hosting: "SaaS", technology: "SaaS éditeur", users: 30, auth: "SSO Entra ID", mfa: true, d: DIC4(3), i: DIC4(3), c: DIC4(2), rto: 24, rpo: 8, nis2: true }, "TMS");
app("app-wms", "Gestion des dépôts (WMS)", { criticality: "Vitale", domain: "Logistique & dépôts", hosting: "On-premise", technology: "Progiciel + Oracle", users: 60, auth: "Active Directory (LDAP)", mfa: false, d: DIC4(4), i: DIC4(4), c: DIC4(2), rto: 8, rpo: 2, nis2: true }, "WMS");
app("app-crm", "CRM clients B2B", { criticality: "Moyenne", domain: "Commercial", hosting: "SaaS", technology: "CRM SaaS", users: 80, auth: "SSO Entra ID", mfa: true, d: DIC4(2), i: DIC4(3), c: DIC4(3), rto: 48, rpo: 24, nis2: false }, "CRM");
app("app-bi", "Power BI – Reporting groupe", { criticality: "Moyenne", domain: "Data & BI", hosting: "SaaS", technology: "Power BI + entrepôt SQL", users: 150, auth: "SSO Entra ID", mfa: true, d: DIC4(2), i: DIC4(3), c: DIC4(3), rto: 72, rpo: 24, nis2: false }, "BI");
app("app-sirh", "SIRH & Paie", { criticality: "Élevée", domain: "RH", hosting: "SaaS", technology: "SaaS éditeur", users: 35, auth: "SSO Entra ID", mfa: true, d: DIC4(2), i: DIC4(4), c: DIC4(4), rto: 120, rpo: 24, nis2: false }, "SIRH");
app("app-iam", "Active Directory / Entra ID", { criticality: "Vitale", domain: "Socle IT", hosting: "Hybride", technology: "AD DS + Entra Connect", users: 900, auth: "Mixte", mfa: true, d: DIC4(4), i: DIC4(4), c: DIC4(4), rto: 2, rpo: 1, nis2: true }, "IAM");
app("app-m365", "Microsoft 365", { criticality: "Élevée", domain: "Socle IT", hosting: "SaaS", technology: "Exchange, Teams, SharePoint", users: 900, auth: "SSO Entra ID", mfa: true, d: DIC4(3), i: DIC4(3), c: DIC4(3), rto: 24, rpo: 4, nis2: true }, "M365");
app("app-rgpd", "Registre RGPD (outil interne)", { criticality: "Faible", domain: "Sécurité", hosting: "On-premise", technology: "Outil interne", users: 3, auth: "Active Directory (LDAP)", mfa: false, rto: 168, rpo: 48, nis2: false }, "RGPD");
app("app-darktrace", "Détection réseau (NDR)", { criticality: "Élevée", domain: "Sécurité", hosting: "Hybride", technology: "Darktrace", users: 4, auth: "SSO Entra ID", mfa: true, rto: 24, rpo: 24, nis2: true }, "NDR");
app("app-factx", "Facturation électronique (PDP)", { criticality: "Élevée", domain: "Finance", hosting: "SaaS", technology: "Plateforme de dématérialisation partenaire", users: 15, auth: "SSO Entra ID", mfa: true, rto: 24, rpo: 4, nis2: true, status: "En projet", goLive: "2026-09-01" }, "PDP");
app("app-ndf", "Notes de frais", { criticality: "Faible", domain: "Finance", hosting: "SaaS", users: 300, auth: "SSO Entra ID", mfa: true, rto: 168, nis2: false }, "NDF");
app("app-old-jaugeage", "Suivi jaugeage v1 (legacy)", { criticality: "Moyenne", domain: "Réseau stations", hosting: "On-premise", technology: "Java / Tomcat 7", users: 2, auth: "Comptes locaux", mfa: false, status: "Dépréciée", decommission: "2026-12-31", nis2: false }, "JAUGE1");
function DIC4(n: number) { return ["1 - Faible", "2 - Moyen", "3 - Fort", "4 - Très fort"][n - 1]; }

// ---------------- Infrastructure ----------------
const inf = (id: string, name: string, f: Record<string, any>) => E(id, "infra", name, { status: "Actif", env: "Production", ...f });
inf("inf-vsphere", "Cluster de virtualisation DC1", { kind: "Cluster / hyperviseur", os: "VMware ESXi 8", hostname: "vcenter.dc1.local", criticality: "Vitale" });
inf("inf-x3-app", "srv-x3-app01", { kind: "Machine virtuelle", os: "Windows Server 2022", hostname: "srv-x3-app01.corp.local", ip: "10.10.2.11", criticality: "Vitale" });
inf("inf-x3-db", "srv-x3-db01 (SQL Server)", { kind: "Base de données", os: "SQL Server 2019", hostname: "srv-x3-db01.corp.local", ip: "10.10.2.12", criticality: "Vitale" });
inf("inf-pricing", "srv-pricing01", { kind: "Machine virtuelle", os: "Windows Server 2019", hostname: "srv-pricing01.corp.local", ip: "10.10.2.31", criticality: "Élevée" });
inf("inf-web-dmz", "srv-web-fioul (DMZ)", { kind: "Machine virtuelle", os: "Debian 11", hostname: "web-fioul.dmz.local", ip: "172.16.1.20", exposed: true, eos: "2026-08-31", criticality: "Élevée" });
inf("inf-mysql", "MySQL portail fioul", { kind: "Base de données", os: "MySQL 5.7", hostname: "db-fioul.dmz.local", ip: "172.16.1.21", eos: "2023-10-31", criticality: "Élevée" });
inf("inf-wms-db", "Oracle WMS", { kind: "Base de données", os: "Oracle 19c", hostname: "ora-wms01.corp.local", ip: "10.10.3.15", criticality: "Vitale" });
inf("inf-wms-app", "srv-wms01", { kind: "Machine virtuelle", os: "RHEL 8", hostname: "srv-wms01.corp.local", ip: "10.10.3.14", criticality: "Vitale" });
inf("inf-talend", "srv-talend01 (ETL)", { kind: "Middleware / ETL", os: "Talend sur RHEL 8", hostname: "srv-talend01.corp.local", ip: "10.10.4.10", criticality: "Élevée" });
inf("inf-n8n", "srv-n8n01 (automatisation)", { kind: "Middleware / ETL", os: "n8n sur Docker", hostname: "srv-n8n01.corp.local", ip: "10.10.4.12", criticality: "Moyenne" });
inf("inf-dc01", "DC01 / DC02 (contrôleurs AD)", { kind: "Annuaire", os: "Windows Server 2022", hostname: "dc01.corp.local", ip: "10.10.1.10", criticality: "Vitale" });
inf("inf-fw", "Pare-feu périmétrique (cluster)", { kind: "Pare-feu", os: "FortiOS 7.4", criticality: "Vitale", exposed: true });
inf("inf-sdwan", "Routeurs SD-WAN stations", { kind: "Équipement réseau", os: "—", criticality: "Vitale" });
inf("inf-gw-monetique", "Passerelle monétique", { kind: "Service cloud", os: "Hébergé prestataire", criticality: "Vitale" });
inf("inf-pg-tlm", "PostgreSQL télémesure (Azure)", { kind: "Service cloud", os: "Azure Database for PostgreSQL", criticality: "Élevée" });
inf("inf-dwh", "Entrepôt de données SQL", { kind: "Base de données", os: "SQL Server 2022", hostname: "srv-dwh01.corp.local", ip: "10.10.4.20", criticality: "Moyenne" });
inf("inf-backup", "Plateforme de sauvegarde", { kind: "Stockage / sauvegarde", os: "Appliance de sauvegarde", hostname: "bkp01.dc2.local", criticality: "Vitale" });
inf("inf-legacy", "srv-legacy-07", { kind: "Machine virtuelle", os: "Windows Server 2012 R2", hostname: "srv-legacy-07.corp.local", ip: "10.10.9.7", eos: "2023-10-10", criticality: "Moyenne" });
inf("inf-jauges", "Jauges connectées (IoT stations)", { kind: "Terminal / IoT", os: "Firmware éditeur", criticality: "Moyenne" });
// Capacité (fictive) : deux serveurs physiques du cluster DC1 et les ressources des VM
inf("inf-esx01", "esx01 – DC1", { kind: "Serveur physique", os: "VMware ESXi 8", hostname: "esx01.dc1.local", ip: "10.10.0.11", cpuCores: 32, cpuOvercommit: 4, ramGb: 512, storageGb: 8000, warrantyEnd: "2027-03-31", serial: "CZ2140XYZ", criticality: "Vitale" });
inf("inf-esx02", "esx02 – DC1", { kind: "Serveur physique", os: "VMware ESXi 8", hostname: "esx02.dc1.local", ip: "10.10.0.12", cpuCores: 32, cpuOvercommit: 4, ramGb: 384, storageGb: 6000, warrantyEnd: "2026-12-31", serial: "CZ2140XZA", criticality: "Vitale" });
Object.assign(entities["inf-x3-app"].f, { host: "inf-esx01", vcpu: 16, vramGb: 96, vdiskGb: 600 });
Object.assign(entities["inf-pricing"].f, { host: "inf-esx01", vcpu: 8, vramGb: 32, vdiskGb: 200 });
Object.assign(entities["inf-wms-app"].f, { host: "inf-esx02", vcpu: 12, vramGb: 64, vdiskGb: 400 });
Object.assign(entities["inf-legacy"].f, { host: "inf-esx02", vcpu: 4, vramGb: 16, vdiskGb: 120 });
Object.assign(entities["inf-web-dmz"].f, { vcpu: 4, vramGb: 8, vdiskGb: 80 });
// Parc (fictif) : postes, PC cyber, téléphones ; besoins PRA par site
Object.assign(entities["site-siege"].f, { praPcInternet: 6, praPcNetwork: 10, praPhone: 4 });
Object.assign(entities["site-es"].f, { praPcInternet: 2, praPcNetwork: 3 });
E("site-agence-montpellier", "site", "Agence de Montpellier", { kind: "Agence", city: "Montpellier", country: "France", praPcInternet: 1, praPcNetwork: 3, praLaptop: 1 });
const dev = (id: string, name: string, f: Record<string, any>) => E(id, "device", name, f);
dev("dev-lot-cyber-net-siege", "Lot PC cyber « réseau » – siège", { kind: "PC cyber « réseau »", status: "Réservé PRA", quantity: 8, site: "site-siege" });
dev("dev-lot-cyber-int-siege", "Lot PC cyber « Internet » – siège", { kind: "PC cyber « Internet »", status: "Réservé PRA", quantity: 6, site: "site-siege" });
dev("dev-lot-cyber-stock", "Lot PC cyber « réseau » en stock", { kind: "PC cyber « réseau »", status: "En stock", quantity: 5, site: "site-dc2" });
dev("dev-lot-portables", "Lot PC portables neufs", { kind: "PC portable", status: "En stock", quantity: 12, site: "site-siege", model: "Dell Latitude 5450" });
dev("dev-lot-tel", "Lot téléphones mobiles", { kind: "Téléphone mobile", status: "En stock", quantity: 7, site: "site-siege", model: "Samsung Galaxy A55" });
dev("dev-pc-0142", "PC portable 0142", { kind: "PC portable", status: "Attribué", assignedTo: "Rémi", site: "site-siege", serial: "5CG3410142", warrantyEnd: "2028-02-28" });
// Profils de poste et arrivées (fictifs)
E("prf-commercial-terrain", "profile", "Commercial terrain", { devices: ["PC portable", "Téléphone mobile"], applications: ["app-crm", "app-m365", "app-ndf"], otherAccess: "Carte carburant\nVéhicule de service", silaeJobs: "Commercial terrain, Attaché commercial", handlerDevices: "Support informatique", handlerDevicesEmail: "support@dyneff.fr", handlerPhone: "Céline", handlerPhoneEmail: "celine@dyneff.fr", handlerAccounts: "Support informatique", handlerAccountsEmail: "support@dyneff.fr" });
E("prf-comptable", "profile", "Comptable", { devices: ["PC portable"], applications: ["app-erp", "app-m365", "app-bi"], silaeJobs: "Comptable, Assistant comptable", handlerDevices: "Support informatique", handlerAccounts: "Support informatique" });
E("arr-julie-martin", "arrival", "Julie Martin", { startDate: "2027-01-05", profile: "prf-commercial-terrain", job: "Commercial terrain", site: "site-agence-montpellier", team: teamId("Agence de Montpellier & Paris"), manager: "Responsable d'agence", origin: "Import Silae", status: "En cours", done: ["acc:compte"] });
E("arr-hugo-garcia", "arrival", "Hugo Garcia", { startDate: "2027-01-12", profile: "prf-comptable", job: "Comptable", site: "site-siege", team: teamId("Comptabilité"), origin: "Saisie", status: "À préparer" });

// ---------------- Données ----------------
E("dat-client", "data", "Identité & coordonnées client", { category: "Personnelle", classification: "Confidentiel", personal: true, format: "Enregistrement", retention: "3 ans après dernier achat", treatment: "Gestion de la relation client" });
E("dat-iban", "data", "Coordonnées bancaires (IBAN)", { category: "Sensible (art. 9 / bancaire)", classification: "Restreint", personal: true, retention: "Durée du mandat + 13 mois", treatment: "Prélèvement SEPA" });
E("dat-carte", "data", "Données de carte carburant (PAN, PIN offset)", { category: "Sensible (art. 9 / bancaire)", classification: "Restreint", personal: false, treatment: "Autorisation des transactions" });
E("dat-plaque", "data", "Plaque d'immatriculation (flottes)", { category: "Personnelle", classification: "Confidentiel", personal: true, treatment: "Contrôle d'usage des cartes flottes" });
E("dat-prix", "data", "Prix de vente carburants", { category: "Commerciale", classification: "Interne", personal: false, format: "JSON" });
E("dat-cuves", "data", "Niveaux de cuves", { category: "Opérationnelle", classification: "Interne", personal: false, format: "MQTT / JSON" });
E("dat-commande", "data", "Commandes fioul", { category: "Commerciale", classification: "Confidentiel", personal: true });
E("dat-ventes", "data", "Tickets & ventes stations", { category: "Financière", classification: "Confidentiel", personal: false });
E("dat-ecritures", "data", "Écritures comptables", { category: "Financière", classification: "Confidentiel", personal: false });
E("dat-salaries", "data", "Données salariés", { category: "Personnelle", classification: "Restreint", personal: true, treatment: "Gestion du personnel et paie" });
E("dat-comptes", "data", "Comptes & droits d'accès", { category: "Technique", classification: "Restreint", personal: true });
E("dat-factures", "data", "Factures", { category: "Financière", classification: "Confidentiel", personal: true });

// ---------------- Flux ----------------
let fl = 0;
function F(name: string, source: string, target: string, f: Record<string, any>) {
  fl++;
  E(`flx-${String(fl).padStart(2, "0")}`, "flow", name, { status: "Actif", qualified: (f.data || []).length > 0, encrypted: true, ...f, source, target }, { code: `FLX-${String(fl).padStart(3, "0")}` });
}
F("Prix vers caisses", "app-prix", "app-pos", { protocol: "HTTPS", port: 443, flowType: "API synchrone", frequency: "Horaire", data: ["dat-prix"] });
F("Remontée des ventes stations", "app-pos", "app-erp", { protocol: "SFTP", port: 22, flowType: "Batch / fichier", frequency: "Quotidienne", via: "inf-talend", data: ["dat-ventes"] });
F("Autorisations cartes en station", "app-pos", "app-cartes", { protocol: "ISO 8583", flowType: "API synchrone", frequency: "Temps réel", via: "inf-gw-monetique", data: ["dat-carte", "dat-plaque"] });
F("Facturation des flottes", "app-cartes", "app-erp", { protocol: "SFTP", port: 22, flowType: "Batch / fichier", frequency: "Mensuelle", via: "inf-talend", data: ["dat-factures", "dat-plaque"] });
F("Niveaux de cuves", "app-telemesure", "app-wms", { protocol: "HTTPS", port: 443, flowType: "API synchrone", frequency: "Horaire", data: ["dat-cuves"] });
F("Commandes fioul vers ERP", "app-fioul", "app-erp", { protocol: "SQL", port: 1433, flowType: "Lien base de données", frequency: "Temps réel", encrypted: false, data: ["dat-commande", "dat-client"] });
F("Commandes vers TMS", "app-erp", "app-tms", { protocol: "HTTPS", port: 443, flowType: "API synchrone", frequency: "Horaire", via: "inf-n8n", data: ["dat-commande"] });
F("Mandats SEPA", "app-fioul", "app-erp", { protocol: "HTTPS", port: 443, flowType: "API synchrone", frequency: "À la demande", data: ["dat-iban"] });
F("Stocks dépôts vers ERP", "app-wms", "app-erp", { protocol: "SQL", port: 1521, flowType: "Lien base de données", frequency: "Horaire", data: ["dat-ventes"] });
F("Alimentation entrepôt BI", "app-erp", "app-bi", { protocol: "SQL", port: 1433, flowType: "Batch / fichier", frequency: "Quotidienne", via: "inf-talend", data: ["dat-ecritures", "dat-ventes"] });
F("Clients B2B vers CRM", "app-erp", "app-crm", { protocol: "HTTPS", port: 443, flowType: "API synchrone", frequency: "Quotidienne", via: "inf-n8n", data: ["dat-client"] });
F("Écritures de paie", "app-sirh", "app-erp", { protocol: "SFTP", port: 22, flowType: "Batch / fichier", frequency: "Mensuelle", data: ["dat-ecritures", "dat-salaries"] });
F("Authentification LDAP", "app-iam", "app-erp", { protocol: "LDAP", port: 389, flowType: "API synchrone", frequency: "Temps réel", encrypted: false, data: ["dat-comptes"] });
F("Synchronisation des identités", "app-iam", "app-m365", { protocol: "HTTPS", port: 443, flowType: "Réplication", frequency: "Temps réel", data: ["dat-comptes"] });
F("Factures sortantes", "app-erp", "app-factx", { protocol: "HTTPS", port: 443, flowType: "API synchrone", frequency: "Quotidienne", data: ["dat-factures"] });
F("Export jaugeage legacy", "app-old-jaugeage", "app-wms", { protocol: "SMB", port: 445, flowType: "Batch / fichier", frequency: "Quotidienne", encrypted: false, data: [] });
F("Télérelève des jauges", "inf-jauges", "app-telemesure", { protocol: "MQTT", port: 8883, flowType: "Message asynchrone", frequency: "Temps réel", data: ["dat-cuves"] });

// ---------------- Risques ----------------
E("rsk-ransom", "risk", "Rançongiciel sur l'ERP et sa base", { targets: ["app-erp", "inf-x3-db", "inf-x3-app"], likelihood: 3, impact: 4, treatment: "Réduire", residual: "Élevé", owner: "act-rssi", controls: "[x] Sauvegardes hors ligne quotidiennes\n[x] EDR sur les serveurs\n[ ] Segmentation du VLAN serveurs ERP\n[ ] Test de restauration complet semestriel" });
E("rsk-portail", "risk", "Compromission du portail fioul exposé (MySQL en fin de support)", { targets: ["app-fioul", "inf-web-dmz", "inf-mysql", "dat-iban"], likelihood: 3, impact: 3, treatment: "Réduire", residual: "Élevé", owner: ACT["act-apps"], controls: "[x] WAF devant le portail\n[ ] Migration MySQL 8\n[ ] Pentest annuel\n[ ] MFA pour les comptes clients" });
E("rsk-monetique", "risk", "Indisponibilité de la passerelle monétique", { targets: ["inf-gw-monetique", "app-pos", "ven-monetique"], likelihood: 2, impact: 4, treatment: "Transférer", residual: "Modéré", owner: ACT["act-reseau"], controls: "[x] Mode dégradé caisse hors ligne\n[x] SLA contractuel 99,9 %\n[ ] Exercice de crise annuel avec le prestataire" });
E("rsk-legacy", "risk", "Serveur legacy non maintenu (Windows 2012 R2)", { targets: ["inf-legacy", "app-old-jaugeage"], likelihood: 3, impact: 2, treatment: "Éviter", residual: "Modéré", owner: ACT["act-infra"], controls: "[ ] Décommissionner avant le 31/12/2026\n[x] Isolement réseau partiel" });
E("rsk-iam", "risk", "Mauvaise gestion des identités et des accès", { targets: ["app-iam", "inf-dc01", "dat-comptes"], likelihood: 2, impact: 4, treatment: "Réduire", residual: "Modéré", owner: "act-rssi", controls: "[x] MFA sur les accès distants\n[ ] Revue trimestrielle des comptes à privilèges\n[ ] Tiering AD" });
E("rsk-fuite", "risk", "Fuite de données clients via un flux non chiffré", { targets: ["dat-client", "dat-commande", "app-fioul"], likelihood: 2, impact: 3, treatment: "Réduire", residual: "Modéré", owner: "act-dpo", controls: "[ ] Chiffrer le lien SQL portail → ERP\n[x] Journalisation des accès" });

// ---------------- Relations ----------------
// Support des processus
[["app-pos", "act-encaisser"], ["app-cartes", "act-encaisser"], ["app-prix", "act-prix"], ["app-telemesure", "act-reappro"], ["app-wms", "act-reappro"], ["app-fioul", "act-commande"], ["app-crm", "act-commande"], ["app-tms", "act-tournee"], ["app-erp", "act-livrer"], ["app-factx", "act-livrer"], ["app-cartes", "act-emettre"], ["app-cartes", "act-factcartes"], ["app-erp", "act-factcartes"], ["app-wms", "act-stock"], ["app-erp", "act-compta"], ["app-sirh", "act-paie"], ["app-iam", "act-iam"], ["app-bi", "pro-support"], ["app-old-jaugeage", "act-reappro"]].forEach(([a, p]) => R("supports", a, p));
// Hébergement
[["app-erp", "inf-x3-app"], ["app-erp", "inf-x3-db"], ["app-prix", "inf-pricing"], ["app-fioul", "inf-web-dmz"], ["app-fioul", "inf-mysql"], ["app-wms", "inf-wms-app"], ["app-wms", "inf-wms-db"], ["app-telemesure", "inf-pg-tlm"], ["app-iam", "inf-dc01"], ["app-bi", "inf-dwh"], ["app-old-jaugeage", "inf-legacy"], ["app-rgpd", "inf-legacy"], ["app-pos", "inf-sdwan"],
 ["inf-x3-app", "inf-vsphere"], ["inf-x3-db", "inf-vsphere"], ["inf-pricing", "inf-vsphere"], ["inf-wms-app", "inf-vsphere"], ["inf-wms-db", "inf-vsphere"], ["inf-talend", "inf-vsphere"], ["inf-n8n", "inf-vsphere"], ["inf-dwh", "inf-vsphere"], ["inf-legacy", "inf-vsphere"], ["inf-web-dmz", "inf-vsphere"], ["inf-mysql", "inf-vsphere"]].forEach(([a, b]) => R("hosted_on", a, b));
// Dépendances
[["app-erp", "app-iam"], ["app-prix", "app-iam"], ["app-wms", "app-iam"], ["app-bi", "app-iam"], ["app-m365", "app-iam"], ["app-pos", "inf-gw-monetique"], ["app-cartes", "inf-gw-monetique"], ["app-fioul", "inf-fw"], ["app-pos", "inf-fw"], ["app-erp", "inf-backup"], ["app-wms", "inf-backup"]].forEach(([a, b]) => R("depends_on", a, b));
// Données manipulées
[["app-erp", "dat-ecritures", "Stockage"], ["app-erp", "dat-client", "Stockage"], ["app-erp", "dat-factures", "Producteur"], ["app-pos", "dat-ventes", "Producteur"], ["app-pos", "dat-carte", "Consommateur"], ["app-cartes", "dat-carte", "Stockage"], ["app-cartes", "dat-plaque", "Stockage"], ["app-prix", "dat-prix", "Producteur"], ["app-telemesure", "dat-cuves", "Stockage"], ["app-fioul", "dat-client", "Producteur"], ["app-fioul", "dat-iban", "Producteur"], ["app-fioul", "dat-commande", "Producteur"], ["app-sirh", "dat-salaries", "Stockage"], ["app-iam", "dat-comptes", "Stockage"], ["app-crm", "dat-client", "Consommateur"], ["app-bi", "dat-ventes", "Consommateur"]].forEach(([a, d, r]) => R("uses_data", a, d, r));
// Localisation
[["inf-vsphere", "site-dc1"], ["inf-x3-app", "site-dc1"], ["inf-x3-db", "site-dc1"], ["inf-dc01", "site-dc1"], ["inf-fw", "site-dc1"], ["inf-backup", "site-dc2"], ["inf-sdwan", "site-stations"], ["inf-jauges", "site-stations"], ["inf-pg-tlm", "site-azure"], ["inf-legacy", "site-dc1"], ["inf-talend", "site-dc1"], ["inf-wms-app", "site-dc1"]].forEach(([a, s]) => R("located_at", a, s));
// Fournisseurs
[["app-erp", "ven-erp"], ["app-pos", "ven-monetique"], ["app-cartes", "ven-monetique"], ["inf-gw-monetique", "ven-monetique"], ["app-telemesure", "ven-telemesure"], ["inf-jauges", "ven-telemesure"], ["inf-pg-tlm", "ven-cloud"], ["app-sirh", "ven-sirh"], ["app-tms", "ven-transport"]].forEach(([a, v]) => R("provided_by", a, v));
// Responsabilités techniques (le propriétaire et les utilisateurs sont des champs de la fiche Solution)
[["act-apps", "app-erp", "Propriétaire technique"], ["act-apps", "app-pos", "Support"], ["act-apps", "app-fioul", "Propriétaire technique"], ["act-infra", "app-iam", "Propriétaire technique"], ["act-rssi", "app-iam", "Référent sécurité"], ["act-infra", "inf-vsphere", "Exploitation"], ["act-infra", "inf-x3-db", "Exploitation"], ["act-dpo", "dat-client", "DPO"], ["act-dpo", "dat-salaries", "DPO"], ["act-rssi", "app-darktrace", "Référent sécurité"], ["act-fin", "pro-support", "Référent métier"], ["act-reseau", "pro-vente", "Référent métier"], ["act-log", "pro-depots", "Référent métier"], ["act-com", "pro-cartes", "Référent métier"], ["act-com", "pro-fioul", "Référent métier"]].forEach(([a, t, r]) => R("responsible", a, t, r));

// ---------------- Fiches Solution : blocs repris de DynMap (valeurs fictives) ----------------
const T = teamId, DIR = dirId, C = companyId;
const GROUPE_FR = [C("Dyneff SAS"), C("Dyneff Retail SAS")];
function P(id: string, f: Record<string, any>) {
  entities[id].f = { ...entities[id].f, validation: "Validée", ...f };
}
P("app-erp", { solutionType: "Logiciel / progiciel", editor: "Sage", ownerService: T("Comptabilité"), userServices: [T("Comptabilité"), T("Contrôle de gestion"), T("Stocks"), T("ADV Détail"), DIR("Dyneff Espagne")], managedBy: "DSI", funding: "Budget DSI", contractEntity: C("Dyneff SAS"), userEntities: [C("Dyneff SAS"), C("Dyneff Retail SAS"), C("Dyneff España")], costModel: "Licence achetée + maintenance", licensePurchase: 240000, amortizationYears: 5, maintenanceAnnual: 52000, otherAnnualCosts: 30000, contractEnd: "2027-12-31", noticeMonths: 6, tacitRenewal: true, licensesTotal: 340, licensesAdmin: 10, licensesUser: 280, licensesReader: 50, realUsersAdmin: 8, realUsersUser: 262, realUsersReader: 20, usersMeasuredAt: "2026-10-31", hostProvider: "Datacenter DC1", dataLocation: "France", outageImpact: "Facturation, comptabilité et stocks arrêtés", pra: "Restauration des VM sur DC2 depuis la sauvegarde quotidienne", backup: true, lastPraTest: "2025-11-14", dependency: "Forte", canWorkWithout: "Non", degradedMode: "Saisie différée des commandes sur tableur", maxOutage: "1 jour", vendorMonopoly: false, vendorRisk: "Faible", knownAlternatives: "ERP du marché pour ETI", takeover: "Prestataire", takeoverSkills: "Paramétrage Sage X3, SQL Server", codeOwnership: "Éditeur", dataExport: "SQL, CSV", reversibility: true, contractRef: "CT-2019-ERP", vendorContact: "Chef de projet TMA",
  alternatives: [{ name: "Sage X3 en SaaS", vendor: "Sage", hosting: "SaaS", annualCost: 150000, oneOffCost: 60000, transitionWeeks: 26, difficulty: 3, dataMigration: "Migration de base outillée par l'éditeur", status: "À étudier", pros: "Plus de serveurs à maintenir", cons: "Coût annuel supérieur" }, { name: "Autre ERP du marché", annualCost: 170000, oneOffCost: 450000, transitionWeeks: 78, difficulty: 5, status: "À étudier", cons: "Projet de 18 mois" }] });
P("app-pos", { solutionType: "Logiciel / progiciel", editor: "Prestataire monétique", ownerService: T("Direction Retail"), userServices: [T("Stations autoroutières – Région Nord"), T("Stations autoroutières – Région Sud"), T("Stations routières")], managedBy: "Prestataire", funding: "Budget DSI", contractEntity: C("Dyneff Retail SAS"), userEntities: [C("Dyneff Retail SAS")], costModel: "Abonnement", subscriptionAnnual: 96000, contractEnd: "2028-12-31", noticeMonths: 12, licensesTotal: 120, realUsersUser: 112, dependency: "Forte", canWorkWithout: "Non", degradedMode: "Caisse hors ligne 24 h", maxOutage: "4 heures", pra: "Mode dégradé local + bascule passerelle de secours", backup: true, vendorMonopoly: true, vendorRisk: "Moyen", takeover: "Impossible", codeOwnership: "Éditeur", reversibility: false, outageImpact: "Impossible d'encaisser par carte" });
P("app-cartes", { solutionType: "SaaS", editor: "Prestataire monétique", ownerService: T("Cartes"), userServices: [T("Cartes"), T("Professionnels & Transporteurs")], managedBy: "Prestataire", funding: "Budget du service", contractEntity: C("Dyneff SAS"), userEntities: [C("Dyneff SAS")], costModel: "Abonnement", subscriptionAnnual: 54000, contractEnd: "2027-06-30", noticeMonths: 6, licensesTotal: 45, realUsersAdmin: 3, realUsersUser: 34, dependency: "Forte", canWorkWithout: "Non", vendorMonopoly: false, vendorRisk: "Faible", takeover: "Prestataire", dataExport: "CSV mensuel", reversibility: true, pra: "PRA de l'éditeur (contrat)", backup: true, alternatives: [{ name: "Plateforme cartes concurrente", transitionWeeks: 40, difficulty: 4, annualCost: 60000, status: "À étudier" }] });
P("app-prix", { solutionType: "Développement interne", ownerService: DIR("Marchés"), userServices: [DIR("Marchés"), T("Direction Retail")], managedBy: "DSI", funding: "Budget DSI", costModel: "Développement interne", maintenanceAnnual: 18000, dependency: "Moyenne", canWorkWithout: "Partiellement", degradedMode: "Prix saisis à la main en station", vendorMonopoly: false, takeover: "Interne", codeOwnership: "Dyneff", backup: true, pra: "Restauration VM" });
P("app-telemesure", { solutionType: "Service managé", editor: "Éditeur télémesure cuves", ownerService: T("Approvisionnements"), userServices: [T("Approvisionnements"), T("Dispatch")], managedBy: "Prestataire", funding: "Budget du service", contractEntity: C("Dyneff Retail SAS"), costModel: "Abonnement", subscriptionAnnual: 36000, contractEnd: "2026-12-31", noticeMonths: 3, tacitRenewal: true, dependency: "Moyenne", canWorkWithout: "Partiellement", degradedMode: "Jaugeage manuel", vendorMonopoly: false, vendorRisk: "Élevé", takeover: "Prestataire" });
P("app-fioul", { solutionType: "Site web", ownerService: T("Direction Détail"), userServices: [T("ADV Détail"), T("Web")], managedBy: "DSI", funding: "Budget DSI", contractEntity: C("Dyneff SAS"), costModel: "Développement interne", maintenanceAnnual: 24000, otherAnnualCosts: 6000, dependency: "Forte", canWorkWithout: "Partiellement", degradedMode: "Commandes par téléphone aux agences", vendorMonopoly: false, takeover: "Interne", codeOwnership: "Dyneff", backup: true, pra: "Restauration VM DMZ" });
P("app-tms", { solutionType: "SaaS", ownerService: T("Dispatch"), userServices: [T("Dispatch")], managedBy: "DSI", funding: "Budget DSI", costModel: "Abonnement", subscriptionAnnual: 28000, contractEnd: "2027-03-31", noticeMonths: 3, licensesTotal: 30, realUsersUser: 22, dependency: "Moyenne", canWorkWithout: "Partiellement", vendorMonopoly: false, takeover: "Prestataire", reversibility: true, pra: "PRA de l'éditeur", backup: true, alternatives: [{ name: "Planification dans l'ERP", transitionWeeks: 16, difficulty: 2, status: "À étudier" }] });
P("app-wms", { solutionType: "Logiciel / progiciel", ownerService: T("Approvisionnements"), userServices: [T("Approvisionnements"), T("Stocks")], managedBy: "DSI", funding: "Budget DSI", costModel: "Licence achetée + maintenance", licensePurchase: 90000, amortizationYears: 5, maintenanceAnnual: 21000, dependency: "Forte", canWorkWithout: "Non", vendorMonopoly: true, vendorRisk: "Moyen", takeover: "Impossible", backup: true, pra: "Restauration VM", contractEnd: "2027-02-28", noticeMonths: 3 });
P("app-crm", { solutionType: "SaaS", ownerService: T("Direction Wholesale"), userServices: [T("Professionnels & Transporteurs"), T("GMS & Revendeurs")], managedBy: "DSI", funding: "Budget du service", costModel: "Abonnement", subscriptionAnnual: 38400, licensesTotal: 80, realUsersUser: 41, dependency: "Faible", canWorkWithout: "Oui", vendorMonopoly: false, takeover: "Prestataire", reversibility: true, pra: "PRA de l'éditeur", backup: true, knownAlternatives: "Nombreux CRM SaaS" });
P("app-bi", { solutionType: "SaaS", editor: "Microsoft", ownerService: T("Cellule Data"), userServices: [T("Contrôle de gestion"), T("Direction Retail"), DIR("Direction générale")], managedBy: "DSI", funding: "Budget DSI", costModel: "Abonnement", subscriptionAnnual: 21600, licensesTotal: 150, realUsersUser: 96, realUsersReader: 0, dependency: "Faible", canWorkWithout: "Oui", vendorMonopoly: false, takeover: "Interne" });
P("app-sirh", { solutionType: "SaaS", ownerService: T("Ressources humaines"), userServices: [T("Ressources humaines")], managedBy: "Prestataire", funding: "Budget du service", contractEntity: C("Dynergies SAS"), userEntities: GROUPE_FR, costModel: "Abonnement", subscriptionAnnual: 42000, contractEnd: "2027-03-31", noticeMonths: 3, dependency: "Forte", canWorkWithout: "Non", vendorMonopoly: false, takeover: "Prestataire", pra: "PRA de l'éditeur", backup: true });
P("app-iam", { solutionType: "Plateforme / middleware", editor: "Microsoft", ownerService: T("Exploitation"), userServices: [DIR("DSI")], managedBy: "DSI", funding: "Budget DSI", costModel: "Gratuit", dependency: "Forte", canWorkWithout: "Non", vendorMonopoly: true, takeover: "Interne", backup: true, pra: "Contrôleurs de domaine sur deux sites" });
P("app-m365", { solutionType: "SaaS", editor: "Microsoft", ownerService: T("Exploitation"), userServices: [DIR("Direction générale"), DIR("Commerce"), DIR("Services Support")], managedBy: "DSI", funding: "Budget DSI", contractEntity: C("Dynergies SAS"), costModel: "Abonnement", subscriptionAnnual: 162000, licensesTotal: 900, realUsersUser: 860, dependency: "Forte", canWorkWithout: "Partiellement", vendorMonopoly: true, takeover: "Interne", pra: "Résilience de l'éditeur", backup: false });
P("app-rgpd", { solutionType: "Développement interne", ownerService: T("Juridique"), userServices: [T("Juridique")], managedBy: "DSI", costModel: "Gratuit", dependency: "Faible", canWorkWithout: "Oui", takeover: "Interne", codeOwnership: "Dyneff" });
P("app-darktrace", { solutionType: "Service managé", editor: "Darktrace", ownerService: DIR("DSI"), userServices: [DIR("DSI")], managedBy: "DSI", funding: "Budget DSI", costModel: "Abonnement", subscriptionAnnual: 60000, dependency: "Moyenne", canWorkWithout: "Oui", vendorMonopoly: false, takeover: "Prestataire" });
P("app-factx", { solutionType: "SaaS", ownerService: T("Comptabilité"), userServices: [T("Comptabilité"), T("Crédit clients")], managedBy: "DSI", funding: "Budget DSI", costModel: "Abonnement", subscriptionAnnual: 14400, dependency: "Moyenne", canWorkWithout: "Partiellement", vendorMonopoly: false });
P("app-ndf", { solutionType: "SaaS", ownerService: T("Comptabilité"), userServices: [DIR("Commerce"), DIR("Services Support")], managedBy: "Service métier", funding: "Budget du service", costModel: "Abonnement", subscriptionAnnual: 7200, dependency: "Faible", canWorkWithout: "Oui", vendorMonopoly: false });
P("app-old-jaugeage", { solutionType: "Développement interne", ownerService: T("Support Retail"), userServices: [T("Support Retail")], managedBy: "Ne sait pas", costModel: "Gratuit", dependency: "Faible", canWorkWithout: "Oui", takeover: "Impossible", codeOwnership: "Prestataire" });

// ---- Solutions hors DSI (exemples du recensement DynMap)
app("app-site-campagne", "Site de campagne marketing", { solutionType: "Site web", criticality: "Faible", domain: "Marketing & web", hosting: "SaaS", editor: "Agence web", ownerService: T("Marketing"), userServices: [T("Marketing"), T("Communication")], managedBy: "Prestataire", funding: "Budget du service", costModel: "Abonnement", subscriptionAnnual: 1800, otherAnnualCosts: 9000, dependency: "Faible", canWorkWithout: "Oui", takeover: "Prestataire", codeOwnership: "Prestataire", validation: "Validée", businessPurpose: "Jeu-concours et collecte de contacts pour la campagne d'hiver" });
app("app-excel-flux", "Rapprochement des flux stations (Excel)", { solutionType: "Fichier Excel / Access critique", criticality: "Élevée", domain: "Finance", hosting: "Poste de travail / fichier", ownerService: T("Flux stations"), userServices: [T("Flux stations")], managedBy: "Service métier", funding: "Gratuite", costModel: "Gratuit", dependency: "Forte", canWorkWithout: "Non", outageImpact: "Rapprochement bancaire des stations bloqué", takeover: "Interne", takeoverSkills: "Macros VBA — une seule personne maîtrise le fichier", validation: "Validée", businessPurpose: "Rapprocher les remontées de caisse et les encaissements bancaires" });
app("app-planning-stations", "Planning des équipes stations (outil en ligne)", { solutionType: "SaaS", criticality: "Moyenne", domain: "Réseau stations", hosting: "SaaS", ownerService: T("Stations autoroutières – Région Nord"), userServices: [T("Stations autoroutières – Région Nord")], managedBy: "Service métier", funding: "Carte bancaire", costModel: "Abonnement", subscriptionAnnual: 348, dependency: "Moyenne", canWorkWithout: "Partiellement", dataLocation: "Inconnue", validation: "Validée", businessPurpose: "Plannings et échanges de postes des équipes" });
app("app-devis-gazelec", "Outil de devis GazElec (no-code)", { solutionType: "No-code", criticality: "Moyenne", domain: "GazElec", hosting: "SaaS", ownerService: T("Agence GazElec – Pôle Vente"), userServices: [T("Agence GazElec – Pôle Vente"), T("Agence GazElec – Pôle Ventes Partenaires")], managedBy: "Service métier", funding: "Budget du service", costModel: "Abonnement", subscriptionAnnual: 1440, dependency: "Moyenne", validation: "À valider", declaredBy: "demo.declarant", declaredByName: "Référent GazElec (déclarant)", businessPurpose: "Chiffrer les offres gaz et électricité des professionnels" });
R("depends_on", "app-excel-flux", "app-m365");
R("supports", "app-excel-flux", "act-compta");
R("uses_data", "app-excel-flux", "dat-ventes", "Consommateur");
R("uses_data", "app-site-campagne", "dat-client", "Producteur");

// ---------------- Conformité ----------------
const NIS2 = [
  ["a", "Politiques d'analyse des risques et de sécurité des SI", ["application", "infra", "process"]],
  ["b", "Gestion des incidents", ["application", "infra"]],
  ["c", "Continuité des activités (sauvegardes, reprise, gestion de crise)", ["application", "process", "infra"]],
  ["d", "Sécurité de la chaîne d'approvisionnement", ["vendor"]],
  ["e", "Sécurité de l'acquisition, du développement et de la maintenance ; gestion des vulnérabilités", ["application", "infra"]],
  ["f", "Évaluation de l'efficacité des mesures de gestion des risques", ["application"]],
  ["g", "Cyberhygiène de base et formation", ["actor"]],
  ["h", "Cryptographie et chiffrement", ["flow", "data", "application"]],
  ["i", "Sécurité RH, contrôle d'accès et gestion des actifs", ["application", "infra", "data"]],
  ["j", "Authentification multifacteur et communications sécurisées", ["application"]],
] as const;
const requirements = NIS2.map(([r, t, a]) => ({ id: `req-nis2-${r}`, frameworkId: "fw-nis2", ref: `Art. 21 §2 ${r})`, title: t, appliesTo: [...a] as EntityType[] }));
const internal = [
  { id: "req-int-1", frameworkId: "fw-int", ref: "INT-01", title: "Toute application critique a un propriétaire métier et technique désigné", appliesTo: ["application"] as EntityType[] },
  { id: "req-int-2", frameworkId: "fw-int", ref: "INT-02", title: "Les flux transportant des données personnelles sont chiffrés", appliesTo: ["flow"] as EntityType[] },
  { id: "req-int-3", frameworkId: "fw-int", ref: "INT-03", title: "Aucun système en production n'est hors support éditeur", appliesTo: ["infra"] as EntityType[] },
];
const asmt: Assessment[] = [];
let aid = 0;
function A(req: string, ent: string, status: Assessment["status"], evidence?: string) {
  asmt.push({ id: `asm-${++aid}`, requirementId: req, entityId: ent, status, evidence, assessedAt: "2026-11-02", assessedBy: "RSSI" });
}
A("req-nis2-j", "app-erp", "Non conforme", "Authentification LDAP sans MFA");
A("req-nis2-j", "app-cartes", "Conforme", "SSO Entra ID + MFA (rapport d'accès oct. 2026)");
A("req-nis2-j", "app-tms", "Conforme", "SSO + MFA");
A("req-nis2-j", "app-fioul", "Non conforme", "Comptes clients sans MFA");
A("req-nis2-j", "app-iam", "Partiel", "MFA sur accès distants uniquement");
A("req-nis2-c", "app-erp", "Partiel", "Sauvegardes OK, test de restauration non réalisé en 2026");
A("req-nis2-c", "app-pos", "Conforme", "Mode dégradé testé en juin 2026");
A("req-nis2-c", "app-wms", "Partiel");
A("req-nis2-e", "inf-mysql", "Non conforme", "MySQL 5.7 hors support");
A("req-nis2-e", "inf-legacy", "Non conforme", "Windows 2012 R2 hors support");
A("req-nis2-e", "app-erp", "Conforme", "Correctifs mensuels appliqués");
A("req-nis2-h", "flx-06", "Non conforme", "Lien SQL non chiffré");
A("req-nis2-h", "flx-03", "Conforme", "Chiffrement bout en bout (PCI DSS)");
A("req-nis2-d", "ven-monetique", "Conforme", "Questionnaire 2026 + attestation PCI DSS");
A("req-nis2-d", "ven-telemesure", "Non conforme", "Questionnaire non retourné");
A("req-nis2-b", "app-darktrace", "Conforme", "Procédure de gestion des incidents v3");
A("req-int-1", "app-erp", "Conforme");
A("req-int-1", "app-pos", "Conforme");
A("req-int-2", "flx-06", "Non conforme", "Données clients en clair");
A("req-int-3", "inf-legacy", "Non conforme");
A("req-int-3", "inf-mysql", "Non conforme");
A("req-int-3", "inf-web-dmz", "Non conforme", "Debian 11 hors support LTS standard");

// ---------------- Découverte (simulée) ----------------
const D = (d: Partial<DiscoveryItem> & { id: string; sourceId: string; kind: DiscoveryItem["kind"]; label: string }): DiscoveryItem => ({ status: "À qualifier", firstSeen: "2026-11-18T06:00:00Z", lastSeen: "2026-11-20T06:00:00Z", ...d });
const discovery: DiscoveryItem[] = [
  D({ id: "dsc-1", sourceId: "src-vcenter", kind: "vm", label: "srv-app-tmp03", hostname: "srv-app-tmp03.corp.local", ip: "10.10.9.23", detail: "VM allumée, 4 vCPU / 16 Go — Tomcat 8 + IIS détectés, aucune application associée", lastActivity: "2025-08-14", signal: "orpheline" }),
  D({ id: "dsc-2", sourceId: "src-vcenter", kind: "vm", label: "srv-legacy-07", hostname: "srv-legacy-07.corp.local", ip: "10.10.9.7", detail: "Windows Server 2012 R2 — hors support", lastActivity: "2026-11-19", signal: "obsolète" }),
  D({ id: "dsc-3", sourceId: "src-vcenter", kind: "vm", label: "vm-test-paie-old", hostname: "vm-test-paie-old.corp.local", ip: "10.10.9.41", detail: "VM de recette d'un ancien logiciel de paie, éteinte depuis 14 mois mais non supprimée", lastActivity: "2025-09-02", signal: "orpheline" }),
  D({ id: "dsc-4", sourceId: "src-edr", kind: "logiciel", label: "Microsoft Copilot (application de bureau)", installs: 37, detail: "Installé hors catalogue sur 37 postes", signal: "shadow-it" }),
  D({ id: "dsc-5", sourceId: "src-edr", kind: "logiciel", label: "ChatGPT Desktop", installs: 12, detail: "Installé hors catalogue", signal: "shadow-it" }),
  D({ id: "dsc-6", sourceId: "src-edr", kind: "logiciel", label: "AnyDesk", installs: 5, detail: "Outil de prise en main à distance non autorisé", signal: "shadow-it" }),
  D({ id: "dsc-7", sourceId: "src-edr", kind: "logiciel", label: "Sage X3 Client", installs: 290, detail: "Client lourd ERP" }),
  D({ id: "dsc-8", sourceId: "src-ndr", kind: "flux", label: "srv-x3-db01 → 10.10.9.23:1433", sourceHost: "srv-x3-db01.corp.local", targetHost: "srv-app-tmp03.corp.local", port: 1433, detail: "Connexions SQL quotidiennes vers une VM non référencée", signal: "inconnu" }),
  D({ id: "dsc-9", sourceId: "src-ndr", kind: "flux", label: "srv-pricing01 → api.prestataire-prix.example:443", sourceHost: "srv-pricing01.corp.local", targetHost: "api.prestataire-prix.example", port: 443, detail: "Appel HTTPS sortant non documenté (relevés de prix concurrents ?)", signal: "inconnu" }),
  D({ id: "dsc-10", sourceId: "src-ndr", kind: "flux", label: "srv-legacy-07 → srv-wms01:445", sourceHost: "srv-legacy-07.corp.local", targetHost: "srv-wms01.corp.local", port: 445, detail: "Partage SMB quotidien" }),
  D({ id: "dsc-11", sourceId: "src-etl", kind: "traitement-etl", label: "Job Talend « EXP_VENTES_DWH »", detail: "Lit srv-x3-db01 (tables ventes) → écrit srv-dwh01, quotidien 02:00", sourceHost: "srv-x3-db01.corp.local", targetHost: "srv-dwh01.corp.local" }),
  D({ id: "dsc-12", sourceId: "src-etl", kind: "traitement-etl", label: "Workflow n8n « Relance impayés fioul »", detail: "Lit ERP (clients, échéances) → envoie e-mails via Microsoft 365", sourceHost: "srv-x3-db01.corp.local", targetHost: "Microsoft 365" }),
  D({ id: "dsc-13", sourceId: "src-snmp", kind: "équipement", label: "Borne Wi-Fi station #047", ip: "192.168.47.3", detail: "Point d'accès client non référencé, firmware 2019", signal: "obsolète" }),
  D({ id: "dsc-14", sourceId: "src-snmp", kind: "équipement", label: "Routeur SD-WAN station #012", ip: "192.168.12.1", detail: "Rapproché du modèle « Routeurs SD-WAN stations »" }),
];

export function buildSeed(): DB {
  const rels = structuredClone(relations);
  const ents = structuredClone(entities);
  applyOrgRef(ents, rels);
  return {
    version: 4,
    entities: ents,
    relations: rels,
    frameworks: [
      { id: "fw-nis2", name: "NIS 2 – Article 21 (mesures de gestion des risques)", version: "Directive (UE) 2022/2555", editable: false },
      { id: "fw-int", name: "Référentiel interne (exemple)", version: "v1", editable: true },
    ],
    requirements: [...requirements, ...internal],
    assessments: structuredClone(asmt),
    discoverySources: [
      { id: "src-vcenter", name: "Hyperviseur (vCenter)", kind: "API vSphere", feeds: "Machines virtuelles, état, ressources, dernière activité", mode: "API", enabled: true, lastRun: "2026-11-20T06:00:00Z" },
      { id: "src-edr", name: "EDR / inventaire postes (Defender, Intune)", kind: "API Microsoft Graph / Defender", feeds: "Logiciels installés, nb de postes, versions → shadow IT", mode: "API", enabled: true, lastRun: "2026-11-20T06:00:00Z" },
      { id: "src-ndr", name: "Détection réseau (Darktrace)", kind: "API Darktrace", feeds: "Équipements vus sur le réseau et connexions (hôte → hôte : port)", mode: "API", enabled: true, lastRun: "2026-11-20T06:00:00Z", note: "Outil déjà en place : source de flux sans agent supplémentaire" },
      { id: "src-etl", name: "Ordonnanceurs ETL (Talend, n8n)", kind: "API / dépôt de jobs", feeds: "Traitements de données → flux qualifiés (source, cible, tables)", mode: "API", enabled: true, lastRun: "2026-11-20T06:00:00Z" },
      { id: "src-snmp", name: "Scan réseau (SNMP / nmap)", kind: "Sonde interne", feeds: "Équipements IP des sites et stations", mode: "Scan", enabled: true, lastRun: "2026-11-19T22:00:00Z" },
      { id: "src-ad", name: "Active Directory", kind: "LDAP", feeds: "Serveurs, groupes applicatifs, comptes de service", mode: "API", enabled: false },
      { id: "src-csv", name: "Import Excel / CSV", kind: "Fichier", feeds: "Reprise de l'existant (inventaires, fichiers de cartographie)", mode: "Fichier", enabled: true },
    ],
    discovery,
    vendorAnswers: {
      "ven-monetique": ["Oui", "Oui", "Oui", "Oui", "Oui", "Partiel", "Oui", "Partiel", "Oui", "Oui"].map((a, i) => ({ questionId: `q${i + 1}`, answer: a as any, evidence: i === 1 ? "Certificat ISO 27001 n° 2026-114" : undefined })),
      "ven-erp": ["Oui", "Oui", "Partiel", "Oui", "Partiel", "Oui", "Oui", "Non", "Oui", "Oui"].map((a, i) => ({ questionId: `q${i + 1}`, answer: a as any })),
      "ven-telemesure": ["Partiel", "Non", "Non", "Partiel", "Non", "Partiel", "Oui", "Non", "Non", "Partiel"].map((a, i) => ({ questionId: `q${i + 1}`, answer: a as any })),
      "ven-cloud": ["Oui", "Oui", "Oui", "Oui", "Oui", "Oui", "Oui", "Oui", "Partiel", "Oui"].map((a, i) => ({ questionId: `q${i + 1}`, answer: a as any })),
    },
    diagrams: atlasModelDiagrams("Rémi (Méthodes & Process)", NOW),
    views: [
      { id: "view-1", name: "Écosystème ERP", mode: "ecosysteme", focusId: "app-erp", depth: 1, layers: ["process", "application", "infra", "data"], createdBy: "Équipe Applications", createdAt: NOW },
      { id: "view-2", name: "Impact – panne du cluster DC1", mode: "impact", focusId: "inf-vsphere", depth: 4, layers: ["process", "application", "infra", "actor"], createdBy: "Équipe Infrastructure", createdAt: NOW },
      { id: "view-3", name: "Où circule la plaque d'immatriculation ?", mode: "flux", dataId: "dat-plaque", layers: ["application", "infra"], createdBy: "DPO", createdAt: NOW },
    ],
    audit: [
      { id: "aud-0", at: NOW, by: "Système", action: "import", target: "Jeu de démonstration chargé", detail: "Données fictives" },
    ],
    customFields: {
      application: [{ key: "cf_licences", label: "Nb de licences", type: "number", group: "Contrat" }],
    },
    currentUser: "Rémi (Méthodes & Process)",
    demoRole: "admin",
  };
}
