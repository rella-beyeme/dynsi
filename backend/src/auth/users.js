import { q } from "../db.js";
import { config } from "../config.js";
import { effectiveScopes, presetScopes } from "../scopes.js";

/**
 * Crée ou met à jour l'utilisateur après authentification.
 * Le rôle vient des groupes (AD) ou des rôles/groupes Entra, sauf s'il a été figé par un admin.
 */
export async function upsertUser(p) {
  const existing = (await q("SELECT * FROM app_user WHERE auth_source=$1 AND username=$2", [p.source, p.username])).rows[0];
  if (existing && !existing.active) return { error: "Compte désactivé dans DynMapSI. Contactez la DSI." };

  // Un modèle d'accès (groupe infra, dev, support) fait de la personne un déclarant avec ces périmètres
  const groupScopes = presetScopes(p.presets || []);
  let role = existing?.role_locked ? existing.role : p.role || (Object.keys(groupScopes).length ? "declarant" : null) || config.defaultRole || null;
  if (!existing?.role_locked && config.firstUserAdmin) {
    const admins = Number((await q("SELECT count(*) FROM app_user WHERE role IN ('admin','superadmin') AND active")).rows[0].count);
    if (admins === 0) role = "admin";
  }
  if (!role) return { error: "Vous n'appartenez à aucun groupe autorisé pour DynMapSI. Demandez l'accès à la DSI." };

  const r = await q(
    `INSERT INTO app_user (username, auth_source, external_id, display_name, email, role, scopes_groups, last_login_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, now())
     ON CONFLICT (auth_source, username) DO UPDATE
       SET external_id=EXCLUDED.external_id, display_name=EXCLUDED.display_name, email=EXCLUDED.email,
           role=CASE WHEN app_user.role_locked THEN app_user.role ELSE EXCLUDED.role END,
           scopes_groups=EXCLUDED.scopes_groups, last_login_at=now()
     RETURNING *`,
    [p.username, p.source, p.externalId || null, p.displayName, p.email, role, groupScopes]
  );
  return { user: r.rows[0] };
}

export const sessionUser = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, email: u.email, role: u.role, auth_source: u.auth_source, must_change: !!u.must_change_password, scopes: u.role === "declarant" ? effectiveScopes(u) : undefined });
