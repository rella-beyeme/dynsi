// =====================================================================
// Configuration (variables d'environnement, voir .env.example)
// =====================================================================
import fs from "node:fs";

const env = process.env;
const bool = (v, d = false) => (v === undefined || v === "" ? d : /^(1|true|yes|oui)$/i.test(v));
const list = (v) => (v || "").split(/[;|]/).map((s) => s.trim()).filter(Boolean);

const publicUrl = (env.PUBLIC_URL || "http://localhost:8083").replace(/\/$/, "");
const production = env.NODE_ENV === "production";

export const config = {
  production,
  port: Number(env.PORT || 3001),
  publicUrl,
  // Instance de recette : bandeau affiché sur toutes les pages (ex. « Recette — copie du 15/12 »)
  instanceLabel: (env.INSTANCE_LABEL || "").trim().slice(0, 80),
  secureCookie: publicUrl.startsWith("https://"),
  // Relais devant l'API : nginx du conteneur front (1) + reverse proxy HTTPS du serveur (2)
  trustProxy: Number(env.TRUST_PROXY || 2),
  sessionSecret: env.SESSION_SECRET || (production ? "" : "dev-only-secret-not-for-production-use-0123456789"),
  sessionHours: Number(env.SESSION_HOURS || 8),
  devLogin: bool(env.DEV_LOGIN) && !production,
  seedOrg: bool(env.SEED_ORG, true),
  seedStarter: bool(env.SEED_STARTER, true),
  seedDemo: bool(env.SEED_DEMO),
  firstUserAdmin: bool(env.FIRST_USER_ADMIN, true),
  // Comptes locaux (e-mail + mot de passe), gérés par les administrateurs dans DynMapSI
  localAuth: bool(env.LOCAL_AUTH, true),
  // Rôle des personnes connectées sans groupe DynMapSI : 'declarant' pendant la collecte,
  // Première connexion Microsoft ou AD sans accès préparé : « guest » (invité, aucun accès,
  // l'administrateur est prévenu) ; « declarant » seulement si NEW_USER_ROLE=declarant.
  // (L'ancien réglage DEFAULT_ROLE n'est plus lu.)
  defaultRole: env.NEW_USER_ROLE === "declarant" ? "declarant" : "guest",
  db: {
    host: env.POSTGRES_HOST || "db",
    port: Number(env.POSTGRES_PORT || 5432),
    database: env.POSTGRES_DB || "dynsi",
    user: env.POSTGRES_USER || "dynsi",
    password: env.POSTGRES_PASSWORD || "",
    ssl: bool(env.POSTGRES_SSL) ? { rejectUnauthorized: bool(env.POSTGRES_SSL_VERIFY, true) } : false,
  },
  entra: {
    enabled: !!(env.ENTRA_TENANT_ID && env.ENTRA_CLIENT_ID && env.ENTRA_CLIENT_SECRET),
    tenantId: env.ENTRA_TENANT_ID,
    clientId: env.ENTRA_CLIENT_ID,
    clientSecret: env.ENTRA_CLIENT_SECRET,
    redirectUri: `${publicUrl}/auth/entra/callback`,
    // Rôles d'application (recommandé) ou ID d'objet de groupes, séparés par « ; »
    roles: {
      superadmin: list(env.ENTRA_SUPERADMIN || "DynMapSI.SuperAdmin"),
      admin: list(env.ENTRA_ADMIN || "DynMapSI.Admin"),
      editor: list(env.ENTRA_EDITOR || "DynMapSI.Editor"),
      business: list(env.ENTRA_BUSINESS || "DynMapSI.Business"),
      declarant: list(env.ENTRA_DECLARANT || "DynMapSI.Declarant"),
    },
    // Modèles d'accès des déclarants (périmètres) donnés par un rôle d'application
    presets: {
      infra: list(env.ENTRA_PRESET_INFRA || "DynMapSI.Infra"),
      dev: list(env.ENTRA_PRESET_DEV || "DynMapSI.Dev"),
      support: list(env.ENTRA_PRESET_SUPPORT || "DynMapSI.Support"),
      manager: list(env.ENTRA_PRESET_MANAGER || "DynMapSI.Manager"),
    },
  },
  ldap: {
    enabled: !!(env.LDAP_URL && env.LDAP_BASE_DN),
    url: env.LDAP_URL, // ldaps://dc01.dyneff.local:636
    baseDN: env.LDAP_BASE_DN,
    bindDN: env.LDAP_BIND_DN,
    bindPassword: env.LDAP_BIND_PASSWORD,
    domain: env.LDAP_DOMAIN || "", // ex. DYNEFF
    upnSuffix: env.LDAP_UPN_SUFFIX || "", // ex. dyneff.local
    tlsVerify: bool(env.LDAP_TLS_VERIFY, true),
    ca: env.LDAP_CA_FILE && fs.existsSync(env.LDAP_CA_FILE) ? fs.readFileSync(env.LDAP_CA_FILE) : undefined,
    groups: {
      superadmin: list(env.LDAP_GROUP_SUPERADMIN),
      admin: list(env.LDAP_GROUP_ADMIN),
      editor: list(env.LDAP_GROUP_EDITOR),
      business: list(env.LDAP_GROUP_BUSINESS),
      declarant: list(env.LDAP_GROUP_DECLARANT),
    },
    // Modèles d'accès des déclarants donnés par un groupe AD
    presets: {
      infra: list(env.LDAP_GROUP_INFRA),
      dev: list(env.LDAP_GROUP_DEV),
      support: list(env.LDAP_GROUP_SUPPORT),
      manager: list(env.LDAP_GROUP_MANAGER),
    },
  },
  connectors: {
    intervalHours: Number(env.CONNECTOR_INTERVAL_HOURS || 24),
    vcenter: { url: env.VCENTER_URL, user: env.VCENTER_USER, password: env.VCENTER_PASSWORD, tlsVerify: bool(env.VCENTER_TLS_VERIFY, true) },
    graph: { tenantId: env.GRAPH_TENANT_ID || env.ENTRA_TENANT_ID, clientId: env.GRAPH_CLIENT_ID, clientSecret: env.GRAPH_CLIENT_SECRET, minDevices: Number(env.GRAPH_MIN_DEVICES || 1) },
    darktrace: { url: env.DARKTRACE_URL, publicToken: env.DARKTRACE_PUBLIC_TOKEN, privateToken: env.DARKTRACE_PRIVATE_TOKEN, tlsVerify: bool(env.DARKTRACE_TLS_VERIFY, true) },
    n8n: { url: env.N8N_URL, apiKey: env.N8N_API_KEY },
    adComputers: bool(env.AD_COMPUTERS_DISCOVERY),
    /** Jeton des sondes installées sur les serveurs (au moins 32 caractères ; vide = sondes refusées) */
    probeToken: env.PROBE_TOKEN && env.PROBE_TOKEN.length >= 32 ? env.PROBE_TOKEN : "",
  },
  // Veille du marché : un service compatible OpenAI (serveur IA interne de préférence). Vide = recherche manuelle.
  ai: { url: (env.AI_URL || "").replace(/\/$/, ""), key: env.AI_KEY || "", model: env.AI_MODEL || "" },
};

export function checkConfig() {
  const errors = [];
  if (!config.sessionSecret || config.sessionSecret.length < 32) errors.push("SESSION_SECRET doit faire au moins 32 caractères");
  if (!config.db.password && config.production) errors.push("POSTGRES_PASSWORD manquant");
  if (config.production && !config.entra.enabled && !config.ldap.enabled && !config.localAuth) errors.push("Aucune méthode de connexion : activez les comptes locaux, Entra ID et/ou LDAP");
  if (config.ldap.enabled && config.ldap.url.startsWith("ldap://") && config.production)
    console.warn("[config] LDAP sans TLS : utilisez ldaps:// (636) en production");
  return errors;
}
