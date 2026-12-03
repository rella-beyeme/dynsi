// =====================================================================
// SSO Microsoft Entra ID (OpenID Connect, code + PKCE) via MSAL Node
// =====================================================================
import { ConfidentialClientApplication, CryptoProvider } from "@azure/msal-node";
import { config } from "../config.js";

const SCOPES = ["openid", "profile", "email"];
let cca;
const crypto = new CryptoProvider();

function client() {
  if (!cca)
    cca = new ConfidentialClientApplication({
      auth: {
        clientId: config.entra.clientId,
        authority: `https://login.microsoftonline.com/${config.entra.tenantId}`,
        clientSecret: config.entra.clientSecret,
      },
      system: { loggerOptions: { piiLoggingEnabled: false } },
    });
  return cca;
}

export async function buildLoginUrl(session) {
  const { verifier, challenge } = await crypto.generatePkceCodes();
  const state = crypto.createNewGuid();
  const nonce = crypto.createNewGuid();
  session.entra = { verifier, state, nonce, at: Date.now() };
  return client().getAuthCodeUrl({
    scopes: SCOPES,
    redirectUri: config.entra.redirectUri,
    codeChallenge: challenge,
    codeChallengeMethod: "S256",
    state,
    nonce,
    responseMode: "query",
    prompt: "select_account",
  });
}

export async function handleCallback(session, query) {
  const pending = session.entra;
  delete session.entra;
  if (query.error) throw new Error(String(query.error_description || query.error).slice(0, 200));
  if (!pending || !query.state || query.state !== pending.state) throw new Error("état de connexion invalide (state)");
  if (Date.now() - pending.at > 10 * 60 * 1000) throw new Error("délai de connexion dépassé");
  const result = await client().acquireTokenByCode({
    code: String(query.code || ""),
    scopes: SCOPES,
    redirectUri: config.entra.redirectUri,
    codeVerifier: pending.verifier,
  });
  const c = result?.idTokenClaims || {};
  if (c.nonce && c.nonce !== pending.nonce) throw new Error("jeton invalide (nonce)");
  if (c.tid && c.tid !== config.entra.tenantId) throw new Error("locataire Entra non autorisé");
  const username = String(c.preferred_username || c.upn || c.email || "").toLowerCase();
  if (!username) throw new Error("identité incomplète");
  const claims = [...(c.roles || []), ...(c.groups || [])];
  return {
    source: "entra",
    username,
    externalId: c.oid,
    displayName: c.name || username,
    email: c.email || (username.includes("@") ? username : null),
    role: mapRole(claims, config.entra.roles),
    presets: mapPresets(claims, config.entra.presets),
    groupsOverflow: !!c._claim_names?.groups,
  };
}

/** Modèles d'accès (périmètres des déclarants) correspondant aux rôles ou groupes reçus. */
export function mapPresets(claims, presets = {}) {
  return Object.entries(presets).filter(([, list]) => (list || []).some((r) => claims.includes(r))).map(([k]) => k);
}

export function mapRole(claims, roles) {
  const has = (list) => list.some((r) => claims.includes(r));
  if (has(roles.superadmin || [])) return "superadmin";
  if (has(roles.admin)) return "admin";
  if (has(roles.editor)) return "editor";
  if (has(roles.business)) return "business";
  if (has(roles.declarant || [])) return "declarant";
  if (has(roles.reader)) return "reader";
  return null;
}
