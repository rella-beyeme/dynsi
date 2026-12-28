import { q } from "./db.js";
import { effectiveScopes, writableTypes } from "./scopes.js";
import { config } from "./config.js";
import { accessFor, writeOk } from "./access.js";

/** « Invité » (guest) : connecté mais sans aucun accès, en attente qu'un administrateur lui donne un rôle. */
export const ROLES = { superadmin: 5, admin: 4, editor: 3, business: 2, declarant: 1, guest: 0 };
export const ROLE_NAMES = ["superadmin", "admin", "editor", "business", "declarant", "guest"];
/** Le rôle « Contributeur métier » n'écrit que dans la couche métier (cf. échange prestataire). */
export const BUSINESS_TYPES = ["process", "actor", "data"];
export const BUSINESS_RELATIONS = ["supports", "responsible", "uses_data"];

/** Session obligatoire ; droits relus en base à chaque requête (compte désactivé = coupé immédiatement). */
export async function requireAuth(req, res, next) {
  const s = req.session?.user;
  if (!s) return res.status(401).json({ error: "Non connecté" });
  try {
    const u = (await q("SELECT id, role, active, must_change_password, scopes, scopes_groups, org_unit FROM app_user WHERE id=$1", [s.id])).rows[0];
    if (!u || !u.active) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: "Compte désactivé" });
    }
    // Mot de passe provisoire : rien d'autre n'est accessible tant qu'il n'est pas changé
    if (u.must_change_password) return res.status(403).json({ error: "Changez votre mot de passe provisoire pour continuer.", code: "PASSWORD_CHANGE" });
    // Rôle et périmètres relus à chaque requête : un changement de droits s'applique tout de suite
    s.role = u.role;
    s.scopes = u.role === "declarant" ? effectiveScopes(u) : undefined;
    s.org_unit = u.org_unit || undefined;
    // Rôles et accès (28 décembre) : pages et droits réglés par l'administrateur pour tout le rôle
    s.access = ["editor", "business"].includes(u.role) ? accessFor((await q("SELECT value FROM app_setting WHERE key='roleAccess'")).rows[0]?.value, u.role) : undefined;
    // Invité : aucune donnée, quelle que soit la route
    if (!ROLES[u.role]) return res.status(403).json({ error: "Votre accès est en attente : un administrateur va vous donner vos droits.", code: "PENDING_ACCESS" });
    next();
  } catch (e) {
    next(e);
  }
}

export const requireRole = (min) => (req, res, next) =>
  (ROLES[req.session.user.role] || 0) >= ROLES[min] && ROLES[req.session.user.role] > 0 ? next() : res.status(403).json({ error: "Droits insuffisants" });

export function canWriteType(user, type) {
  if (!writeOk(user)) return false;
  if (ROLES[user.role] >= ROLES.editor) return true;
  // Déclarant : les fiches Solution, plus les types de ses périmètres ouverts en modification
  if (user.role === "declarant") return writableTypes(user.scopes || { solutions: "write" }).has(type);
  return user.role === "business" && BUSINESS_TYPES.includes(type);
}

/** Déclarations encore « À valider » faites par cet utilisateur (il peut les retirer). */
export const ownPending = (user, row) => !!row && row.type === "application" && row.fields?.validation === "À valider" && row.fields?.declaredBy === user.username;
/** Relations qu'un déclarant peut poser depuis sa solution */
export const DECLARANT_RELATIONS = ["supports", "hosted_on", "depends_on", "uses_data", "provided_by"];

/** Anti-CSRF : en-tête dédié + contrôle d'origine sur toute requête d'écriture. */
export function csrf(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (!["DynMapSI", "DynSI"].includes(req.get("X-Requested-With"))) return res.status(403).json({ error: "Requête refusée (CSRF)" });
  const origin = req.get("Origin");
  if (origin && origin !== config.publicUrl && !(config.devLogin && /^http:\/\/localhost(:\d+)?$/.test(origin)))
    return res.status(403).json({ error: "Origine refusée : l'adresse ouverte dans le navigateur ne correspond pas à PUBLIC_URL" });
  next();
}
