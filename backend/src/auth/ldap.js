// =====================================================================
// Active Directory local (LDAPS) : vérification du mot de passe par bind,
// groupes imbriqués via LDAP_MATCHING_RULE_IN_CHAIN.
// =====================================================================
import { Client } from "ldapts";
import { config } from "../config.js";
import { mapPresets, mapRole } from "./entra.js";

const esc = (s) => String(s).replace(/[\\*()\0]/g, (c) => "\\" + c.charCodeAt(0).toString(16).padStart(2, "0"));
const newClient = () =>
  new Client({
    url: config.ldap.url,
    timeout: 8000,
    connectTimeout: 8000,
    tlsOptions: config.ldap.url?.startsWith("ldaps") ? { ca: config.ldap.ca, rejectUnauthorized: config.ldap.tlsVerify } : undefined,
  });

/** DYNEFF\jdupont, jdupont@dyneff.local ou jdupont → sAMAccountName */
export function normalizeLogin(input) {
  let u = String(input || "").trim();
  if (u.includes("\\")) u = u.split("\\").pop();
  return u.slice(0, 128);
}

export async function authenticate(login, password) {
  const raw = String(login || "").trim();
  if (!raw || !password) throw new Error("Identifiant et mot de passe requis");
  if (/[\x00-\x1f]/.test(raw)) throw new Error("Identifiant invalide");
  const sam = normalizeLogin(raw);
  const svc = newClient();
  try {
    if (config.ldap.bindDN) await svc.bind(config.ldap.bindDN, config.ldap.bindPassword);
    const filter = sam.includes("@")
      ? `(&(objectCategory=person)(objectClass=user)(userPrincipalName=${esc(sam)}))`
      : `(&(objectCategory=person)(objectClass=user)(sAMAccountName=${esc(sam)}))`;
    const { searchEntries } = await svc.search(config.ldap.baseDN, {
      scope: "sub",
      filter,
      attributes: ["dn", "sAMAccountName", "userPrincipalName", "displayName", "mail", "userAccountControl", "objectGUID"],
      sizeLimit: 2,
    });
    if (searchEntries.length !== 1) throw new Error("Identifiant ou mot de passe incorrect");
    const u = searchEntries[0];
    if (Number(u.userAccountControl) & 2) throw new Error("Compte AD désactivé");

    // Vérification du mot de passe : bind avec le DN de l'utilisateur
    const userClient = newClient();
    try {
      await userClient.bind(u.dn, password);
    } catch {
      throw new Error("Identifiant ou mot de passe incorrect");
    } finally {
      await userClient.unbind().catch(() => {});
    }

    // Groupes (y compris imbriqués) parmi ceux configurés
    const wanted = [...Object.values(config.ldap.groups), ...Object.values(config.ldap.presets || {})].flat();
    const memberOf = [];
    for (const g of wanted) {
      const r = await svc.search(g, { scope: "base", filter: `(member:1.2.840.113556.1.4.1941:=${esc(u.dn)})`, attributes: ["dn"] }).catch(() => ({ searchEntries: [] }));
      if (r.searchEntries.length) memberOf.push(g);
    }
    const lower = memberOf.map((x) => x.toLowerCase());
    const roles = Object.fromEntries(Object.entries(config.ldap.groups).map(([k, v]) => [k, v.map((x) => x.toLowerCase())]));
    const sAM = String(u.sAMAccountName || sam).toLowerCase();
    return {
      source: "ad",
      username: config.ldap.domain ? `${config.ldap.domain.toUpperCase()}\\${sAM}` : sAM,
      externalId: Buffer.isBuffer(u.objectGUID) ? u.objectGUID.toString("hex") : String(u.objectGUID || ""),
      displayName: String(u.displayName || sAM),
      email: u.mail ? String(u.mail) : null,
      role: mapRole(lower, roles),
      presets: mapPresets(lower, Object.fromEntries(Object.entries(config.ldap.presets || {}).map(([k, v]) => [k, v.map((x) => x.toLowerCase())]))),
    };
  } finally {
    await svc.unbind().catch(() => {});
  }
}

/** Ordinateurs AD (serveurs) — utilisé par le connecteur de découverte. */
export async function listServers() {
  const c = newClient();
  try {
    if (config.ldap.bindDN) await c.bind(config.ldap.bindDN, config.ldap.bindPassword);
    const { searchEntries } = await c.search(config.ldap.baseDN, {
      scope: "sub",
      filter: "(&(objectCategory=computer)(operatingSystem=*Server*))",
      attributes: ["cn", "dNSHostName", "operatingSystem", "operatingSystemVersion", "lastLogonTimestamp", "userAccountControl", "description"],
      paged: { pageSize: 500 },
    });
    return searchEntries;
  } finally {
    await c.unbind().catch(() => {});
  }
}
