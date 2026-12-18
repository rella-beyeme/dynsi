import express from "express";
import { q } from "../db.js";
import { audit } from "../audit.js";
import { requireRole, ROLES, ROLE_NAMES } from "../security.js";
import { hashPassword, generatePassword } from "../auth/password.js";
import { tx } from "../db.js";
import { cleanFields } from "./data.js";
import { cleanScopes, effectiveScopes } from "../scopes.js";

const SCOPE_FR = { solutions: "Référentiel SI", flux: "Bases de données", usages: "Qui utilise quoi ?", cartographie: "Cartographie", studio: "Schémas", couts: "Coûts & dépendances", conformite: "Conformité NIS 2", risques: "Risques", fournisseurs: "Fournisseurs", infra: "Capacité des serveurs", parc: "Parc & PRA", arrivees: "Arrivées", pilotage: "Pilotage" };
const scopesText = (s) => Object.entries(s || {}).map(([k, v]) => `${SCOPE_FR[k] || k} (${v === "write" ? "modification" : "consultation"})`).join(", ") || "aucun";

const ACTION_FR = { login: "connexion", logout: "déconnexion", login_failed: "échec de connexion", login_refused: "connexion refusée", password_changed: "mot de passe changé", password_failed: "échec changement de mot de passe", account_created: "compte créé", password_reset: "mot de passe réinitialisé" };
export const adminRouter = express.Router();
adminRouter.use(requireRole("admin"));
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

adminRouter.get("/users", wrap(async (req, res) => {
  const rows = (await q(`SELECT id, username, auth_source, display_name, email, role, role_locked, active, last_login_at, created_at,
      must_change_password, is_test, (locked_until IS NOT NULL AND locked_until > now()) AS locked, scopes, scopes_groups, access_request, org_unit
    FROM app_user ORDER BY active DESC, display_name`)).rows;
  res.json(rows.map((r) => ({ ...r, effective_scopes: r.role === "declarant" ? effectiveScopes(r) : undefined })));
}));

/** Rattachement valide : une direction ou un département existant de l'organigramme, sinon rien */
async function orgUnit(v) {
  const id = String(v || "").trim();
  if (!id) return null;
  const r = (await q("SELECT id FROM entity WHERE id=$1 AND type='actor' AND fields->>'kind' IN ('Direction','Équipe','Département')", [id])).rows[0];
  if (!r) throw Object.assign(new Error("Direction ou département inconnu"), { status: 400 });
  return r.id;
}

/** Seul un super administrateur gère les comptes administrateurs et super administrateurs. */
const canManage = (me, targetRole, newRole) =>
  me.role === "superadmin" || ((ROLES[targetRole || "guest"] ?? 0) < ROLES.admin && (ROLES[newRole || "guest"] ?? 0) < ROLES.admin);
const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{2,20}$/;

/** Création d'un compte local : mot de passe provisoire affiché une seule fois, à changer à la 1re connexion. */
adminRouter.post("/users/local", wrap(async (req, res) => {
  const b = req.body || {};
  const email = String(b.email || "").trim().toLowerCase();
  const name = String(b.display_name || "").trim().slice(0, 120) || email;
  const role = ROLE_NAMES.includes(b.role) ? b.role : "guest";
  if (!EMAIL.test(email)) return res.status(400).json({ error: "Adresse e-mail invalide" });
  if (!canManage(req.session.user, null, role)) return res.status(403).json({ error: "Seul un super administrateur peut créer un compte administrateur" });
  if ((await q("SELECT 1 FROM app_user WHERE auth_source='local' AND lower(username)=$1", [email])).rowCount) return res.status(409).json({ error: "Un compte local existe déjà avec cet e-mail" });
  const temp = generatePassword();
  const u = (await q(
    `INSERT INTO app_user (username, auth_source, display_name, email, role, role_locked, password_hash, must_change_password, is_test, scopes)
     VALUES ($1,'local',$2,$1,$3,true,$4,true,$5,$6) RETURNING id, username, display_name, role`,
    [email, name, role, await hashPassword(temp), !!b.is_test, role === "declarant" ? cleanScopes(b.scopes) : {}]
  )).rows[0];
  await audit(req, "account_created", "app_user", u.id, { text: `Compte local, rôle ${role}${role === "declarant" ? `, périmètres : ${scopesText(effectiveScopes({ scopes: cleanScopes(b.scopes) }))}` : ""}${b.is_test ? " (test)" : ""}` }, name);
  res.status(201).json({ ...u, temporary_password: temp });
}));

/** Nouveau mot de passe provisoire (compte local) : déverrouille et ferme les sessions ouvertes. */
adminRouter.post("/users/:id/reset-password", wrap(async (req, res) => {
  const id = Number(req.params.id);
  const u = (await q("SELECT * FROM app_user WHERE id=$1", [id])).rows[0];
  if (!u || u.auth_source !== "local") return res.status(400).json({ error: "Seuls les comptes locaux ont un mot de passe DynMapSI" });
  if (!canManage(req.session.user, u.role, u.role)) return res.status(403).json({ error: "Seul un super administrateur peut réinitialiser un compte administrateur" });
  const temp = generatePassword();
  await q("UPDATE app_user SET password_hash=$2, must_change_password=true, failed_logins=0, locked_until=NULL WHERE id=$1", [id, await hashPassword(temp)]);
  await q(`DELETE FROM "session" WHERE sess->'user'->>'id' = $1`, [String(id)]);
  await audit(req, "password_reset", "app_user", id, { text: "Mot de passe provisoire généré" }, u.display_name || u.username);
  res.json({ id, temporary_password: temp });
}));

adminRouter.patch("/users/:id", wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.session.user.id) return res.status(400).json({ error: "Vous ne pouvez pas modifier vos propres droits" });
  const before = (await q("SELECT * FROM app_user WHERE id=$1", [id])).rows[0];
  if (!before) return res.status(404).json({ error: "Utilisateur introuvable" });
  const b = req.body || {};
  const role = ROLE_NAMES.includes(b.role) ? b.role : before.role;
  if (!canManage(req.session.user, before.role, role)) return res.status(403).json({ error: "Seul un super administrateur peut modifier un compte administrateur" });
  const locked = typeof b.role_locked === "boolean" ? b.role_locked : before.role_locked;
  const active = typeof b.active === "boolean" ? b.active : before.active;
  // Périmètres cochés à la main (déclarants) : gardés d'une connexion à l'autre
  const scopes = b.scopes !== undefined ? cleanScopes(b.scopes) : before.scopes || {};
  // Rattachement : une direction ou un département de l'organigramme
  const org = b.org_unit !== undefined ? await orgUnit(b.org_unit) : before.org_unit;
  // Un rôle donné à un invité clôt sa demande d'accès
  const u = (await q("UPDATE app_user SET role=$2, role_locked=$3, active=$4, scopes=$5, org_unit=$6, access_request = CASE WHEN $2 = 'guest' THEN access_request ELSE NULL END WHERE id=$1 RETURNING *", [id, role, locked, active, scopes, org])).rows[0];
  if (!active) await q(`DELETE FROM "session" WHERE sess->'user'->>'id' = $1`, [String(id)]);
  const scopeChange =
    (JSON.stringify(before.scopes || {}) !== JSON.stringify(scopes) ? `, périmètres : ${scopesText(before.scopes)} → ${scopesText(scopes)}` : "") +
    ((before.org_unit || null) !== (org || null) ? `, rattachement : ${before.org_unit || "aucun"} → ${org || "aucun"}` : "");
  await audit(req, "droits", "app_user", id, { text: `rôle ${before.role}→${role}, figé ${locked}, actif ${active}${scopeChange}`, before: { role: before.role, role_locked: before.role_locked, active: before.active, scopes: before.scopes } }, u.display_name || u.username);
  res.json({ ...u, effective_scopes: u.role === "declarant" ? effectiveScopes(u) : undefined });
}));

// ---------------------------------------------------------------------
// Accès préparés : rôle et périmètres fixés par adresse e-mail avant la
// première connexion. Si la personne s'est déjà connectée, son compte est
// mis à jour tout de suite.
// ---------------------------------------------------------------------
adminRouter.get("/invites", wrap(async (req, res) => {
  const rows = (await q(
    `SELECT i.*, u.display_name AS used_by_name FROM user_invite i LEFT JOIN app_user u ON u.id = i.used_by
     WHERE i.used_at IS NULL OR i.used_at > now() - interval '30 days' ORDER BY i.used_at IS NOT NULL, i.created_at DESC LIMIT 500`
  )).rows;
  res.json(rows);
}));

adminRouter.post("/invites", wrap(async (req, res) => {
  const b = req.body || {};
  const me = req.session.user;
  const role = ROLE_NAMES.includes(b.role) ? b.role : "declarant";
  if (!canManage(me, null, role)) return res.status(403).json({ error: "Seul un super administrateur peut préparer un accès administrateur" });
  const scopes = role === "declarant" ? cleanScopes(b.scopes) : {};
  const note = String(b.note || "").trim().slice(0, 300) || null;
  const org = await orgUnit(b.org_unit);
  const raw = Array.isArray(b.emails) ? b.emails : String(b.emails || b.email || "").split(/[\s,;]+/);
  const emails = [...new Set(raw.map((x) => String(x).trim().toLowerCase().replace(/^<|>$/g, "")).filter(Boolean))].slice(0, 300);
  if (!emails.length) return res.status(400).json({ error: "Indiquez au moins une adresse e-mail" });
  const name = emails.length === 1 ? String(b.display_name || "").trim().slice(0, 120) || null : null;
  const out = { prepared: [], applied: [], invalid: [], refused: [] };
  const detail = `rôle ${role}${role === "declarant" ? `, périmètres : ${scopesText(effectiveScopes({ scopes }))}` : ""}`;
  for (const email of emails) {
    if (!EMAIL.test(email)) {
      out.invalid.push(email);
      continue;
    }
    // Déjà connectée par Microsoft ou l'AD : on met son compte à jour directement
    const users = (await q("SELECT * FROM app_user WHERE auth_source IN ('entra','ad') AND (lower(email)=$1 OR lower(username)=$1)", [email])).rows;
    if (users.length) {
      for (const u of users) {
        if (u.id === me.id || !canManage(me, u.role, role)) {
          out.refused.push(email);
          continue;
        }
        await q("UPDATE app_user SET role=$2, role_locked=true, scopes=$3, org_unit=COALESCE($4, org_unit), access_request=NULL WHERE id=$1", [u.id, role, scopes, org]);
        await audit(req, "droits", "app_user", u.id, { text: `Accès fixé par adresse e-mail : ${detail}`, before: { role: u.role, scopes: u.scopes } }, u.display_name || u.username);
        out.applied.push(email);
      }
      continue;
    }
    const r = (await q(
      `INSERT INTO user_invite (email, display_name, role, scopes, note, created_by, org_unit) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (email) WHERE used_at IS NULL DO UPDATE SET display_name=COALESCE(EXCLUDED.display_name, user_invite.display_name), role=EXCLUDED.role, scopes=EXCLUDED.scopes, note=EXCLUDED.note, created_by=EXCLUDED.created_by, org_unit=EXCLUDED.org_unit, created_at=now()
       RETURNING id`,
      [email, name, role, scopes, note, me.username, org]
    )).rows[0];
    await audit(req, "accès préparé", "user_invite", r.id, { text: `${detail}${note ? ` · ${note}` : ""}` }, email);
    out.prepared.push(email);
  }
  res.status(201).json(out);
}));

/** Point 110 : valider l'accès demandé par un référent pour un collègue */
adminRouter.post("/invites/:id/approve", wrap(async (req, res) => {
  const i = (await q("UPDATE user_invite SET pending=false WHERE id=$1 AND used_at IS NULL AND pending RETURNING *", [Number(req.params.id)])).rows[0];
  if (!i) return res.status(404).json({ error: "Demande introuvable ou déjà validée" });
  await audit(req, "accès préparé", "user_invite", i.id, { text: `Demande de ${i.requested_by} validée : rôle ${i.role}` }, i.email);
  res.json({ ok: true });
}));

adminRouter.delete("/invites/:id", wrap(async (req, res) => {
  const i = (await q("SELECT * FROM user_invite WHERE id=$1 AND used_at IS NULL", [Number(req.params.id)])).rows[0];
  if (!i) return res.status(404).json({ error: "Accès préparé introuvable ou déjà utilisé" });
  if (!canManage(req.session.user, i.role, i.role)) return res.status(403).json({ error: "Seul un super administrateur peut retirer un accès administrateur" });
  await q("DELETE FROM user_invite WHERE id=$1", [i.id]);
  await audit(req, "accès retiré", "user_invite", i.id, { text: `rôle ${i.role} (jamais utilisé)` }, i.email);
  res.json({ ok: true });
}));

/** Journal complet (connexions incluses), filtrable, exportable. */
adminRouter.get("/audit", wrap(async (req, res) => {
  const params = [];
  const where = [];
  const inv = Object.fromEntries(Object.entries(ACTION_FR).map(([k, v]) => [v, k]));
  if (req.query.action) (params.push(inv[String(req.query.action)] || String(req.query.action)), where.push(`action = $${params.length}`));
  if (req.query.q) (params.push(`%${String(req.query.q)}%`), where.push(`(target_label ILIKE $${params.length} OR username ILIKE $${params.length} OR detail::text ILIKE $${params.length})`));
  const limit = Math.min(Number(req.query.limit) || 500, 5000);
  const rows = (await q(`SELECT id, at, username, action, target_type, target_id, target_label, detail, ip FROM audit_log ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY at DESC LIMIT ${limit}`, params)).rows;
  for (const r of rows) r.action = ACTION_FR[r.action] || r.action;
  if (req.query.format === "csv") {
    const esc = (v) => {
      let s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // protection injection de formules
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = ["Date;Utilisateur;Action;Type;Objet;Détail;IP", ...rows.map((r) => [r.at.toISOString(), r.username, r.action, r.target_type, r.target_label || r.target_id, r.detail?.text || r.detail, r.ip].map(esc).join(";"))];
    await audit(req, "export", "audit", null, { text: `Journal d'audit (${rows.length} lignes)` }, "Journal d'audit");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="journal-audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send("﻿" + lines.join("\n"));
  }
  res.json(rows);
}));


// ---------------------------------------------------------------------
// Reprise d'un export (démonstration utilisée en atelier, autre instance).
// Objets et liens seulement ; un objet existant est mis à jour (même id).
// ---------------------------------------------------------------------
const IMPORT_TYPES = ["application", "process", "infra", "data", "flow", "actor", "site", "vendor", "risk", "device", "profile", "arrival"];
const IMPORT_REL = ["supports", "hosted_on", "depends_on", "uses_data", "located_at", "responsible", "provided_by"];
const IMPORT_ID = /^[a-z]{2,6}-[A-Za-z0-9_-]{1,60}$/;

adminRouter.post("/import", wrap(async (req, res) => {
  const b = req.body || {};
  const ents = Object.values(b.entities || {});
  const rels = Array.isArray(b.relations) ? b.relations : [];
  if (!ents.length || ents.length > 20000 || rels.length > 50000) return res.status(400).json({ error: "Ce fichier n'est pas un export DynMapSI valide" });
  const who = req.session.user.display_name || req.session.user.username;
  const stats = { created: 0, updated: 0, skipped: 0, relations: 0, errors: [] };
  await tx(async (c) => {
    const sorted = ents.sort((x, y) => (x?.type === "flow") - (y?.type === "flow"));
    for (const e of sorted) {
      if (!e || !IMPORT_ID.test(String(e.id)) || !IMPORT_TYPES.includes(e.type) || !String(e.name || "").trim()) {
        stats.skipped++;
        continue;
      }
      await c.query("SAVEPOINT imp");
      try {
        const fields = cleanFields(e.f || {});
        const exists = (await c.query("SELECT 1 FROM entity WHERE id=$1", [e.id])).rowCount > 0;
        const code = e.code ? String(e.code).slice(0, 40) : null;
        const dup = code ? (await c.query("SELECT 1 FROM entity WHERE upper(code)=upper($1) AND id<>$2", [code, e.id])).rowCount > 0 : false;
        if (exists)
          await c.query("UPDATE entity SET name=$2, code=$3, description=$4, fields=$5, version=version+1, updated_by=$6, updated_at=now() WHERE id=$1", [e.id, String(e.name).slice(0, 200), dup ? null : code, e.description ? String(e.description).slice(0, 4000) : null, fields, who]);
        else
          await c.query("INSERT INTO entity (id, type, name, code, description, fields, source, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,'import',$7,$7)", [e.id, e.type, String(e.name).slice(0, 200), dup ? null : code, e.description ? String(e.description).slice(0, 4000) : null, fields, who]);
        stats[exists ? "updated" : "created"]++;
        await c.query("RELEASE SAVEPOINT imp");
      } catch (err) {
        await c.query("ROLLBACK TO SAVEPOINT imp");
        stats.skipped++;
        if (stats.errors.length < 10) stats.errors.push(`${e.name} : ${err.message}`);
      }
    }
    for (const r of rels) {
      if (!r || !IMPORT_REL.includes(r.kind) || !IMPORT_ID.test(String(r.from)) || !IMPORT_ID.test(String(r.to))) continue;
      const id = IMPORT_ID.test(String(r.id)) ? r.id : `rel-i${Math.random().toString(36).slice(2, 10)}`;
      const out = await c.query(
        "INSERT INTO relation (id, kind, from_id, to_id, role, created_by) SELECT $1,$2,$3,$4,$5,$6 WHERE EXISTS (SELECT 1 FROM entity WHERE id=$3) AND EXISTS (SELECT 1 FROM entity WHERE id=$4) ON CONFLICT DO NOTHING",
        [id, r.kind, r.from, r.to, r.role ? String(r.role).slice(0, 80) : null, who]
      );
      stats.relations += out.rowCount;
    }
    await audit(req, "import", "entity", null, { text: `${stats.created} créés, ${stats.updated} mis à jour, ${stats.skipped} ignorés, ${stats.relations} liens` }, "Reprise d'un export", c);
  });
  res.json(stats);
}));


// ---------------------------------------------------------------------
// Reprise d'Atlas (point 70, maquette validée le 17 décembre).
// Le navigateur lit l'export et prépare la reprise ; le serveur l'applique
// en une transaction : copie des fiches, liens et schémas juste avant,
// création des sites et des équipements (jamais d'écrasement : une fiche
// existante n'est complétée que là où elle est vide), réseaux du plan IP
// versés dans l'Adressage du « Plan logique » de chaque site.
// ---------------------------------------------------------------------
const REPRISE_ID = /^(sit|inf)-atl[A-Za-z0-9_-]{1,52}$/;
const SITE_KINDS = ["Siège", "Datacenter", "Dépôt pétrolier", "Station-service", "Agence", "Cloud"];
const INFRA_KINDS = ["Serveur physique", "Serveur IA (GPU)", "Machine virtuelle", "Cluster / hyperviseur", "Base de données", "Middleware / ETL", "Équipement réseau", "Pare-feu", "Service cloud", "Stockage / sauvegarde", "Annuaire", "Terminal / IoT"];
const s200 = (v, n = 200) => String(v ?? "").trim().slice(0, n);
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const CIDR = /^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/;

adminRouter.post("/atlas-reprise", wrap(async (req, res) => {
  const b = req.body || {};
  const label = s200(b.label, 60) || "Reprise Atlas";
  const sites = Array.isArray(b.sites) ? b.sites : [];
  const devices = Array.isArray(b.devices) ? b.devices : [];
  const complete = Array.isArray(b.complete) ? b.complete : [];
  const nets = Array.isArray(b.nets) ? b.nets : [];
  if (sites.length > 2000 || devices.length > 10000 || complete.length > 10000 || nets.length > 2000) return res.status(413).json({ error: "Reprise trop volumineuse" });
  if (!sites.length && !devices.length && !complete.length && !nets.length) return res.status(400).json({ error: "Rien à reprendre" });
  const who = req.session.user.display_name || req.session.user.username;
  const owner = req.session.user.username;
  const out = { sitesCreated: 0, devicesCreated: 0, completed: 0, netsAdded: 0, plans: 0, skipped: 0 };
  const created = [];
  const createdDiagrams = [];
  const row = await tx(async (c) => {
    // Copie juste avant : fiches, liens et schémas d'infrastructure
    const snap = (await c.query(`SELECT jsonb_build_object(
        'entities', (SELECT coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) FROM entity e),
        'relations', (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) FROM relation r),
        'diagrams', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'graph', d.graph, 'generation', d.generation)), '[]'::jsonb) FROM diagram d WHERE d.kind = 'infrastructure')) AS s`)).rows[0].s;
    const ins = async (id, type, name, fields) => {
      const r = await c.query("INSERT INTO entity (id, type, name, fields, source, created_by, updated_by) VALUES ($1,$2,$3,$4,'import',$5,$5) ON CONFLICT (id) DO NOTHING", [id, type, name, cleanFields(fields), who]);
      if (r.rowCount) created.push(id);
      return r.rowCount > 0;
    };
    for (const x of sites) {
      if (!REPRISE_ID.test(String(x?.id)) || !String(x.id).startsWith("sit-") || !s200(x.name)) { out.skipped++; continue; }
      const f = { kind: SITE_KINDS.includes(x.kind) ? x.kind : undefined, country: ["France", "Espagne", "UE"].includes(x.country) ? x.country : undefined, tags: [label], atlasId: s200(x.atlasId, 120) };
      if (await ins(x.id, "site", s200(x.name), f)) out.sitesCreated++;
    }
    const siteOk = async (id) => !id || (await c.query("SELECT 1 FROM entity WHERE id=$1 AND type='site'", [id])).rowCount > 0;
    for (const x of devices) {
      if (!REPRISE_ID.test(String(x?.id)) || !String(x.id).startsWith("inf-") || !s200(x.name) || !INFRA_KINDS.includes(x.kind)) { out.skipped++; continue; }
      const site = (await siteOk(x.site)) ? s200(x.site, 80) : "";
      const ip = IPV4.test(String(x.ip || "")) ? x.ip : "";
      const other = (Array.isArray(x.aliases) ? x.aliases : []).map((a) => s200(a, 100)).filter(Boolean).slice(0, 10).join(", ");
      const f = { kind: x.kind, status: "Actif", ip, site, otherNames: other, tags: [label], atlasId: s200(x.atlasId, 120) };
      if (await ins(x.id, "infra", s200(x.name), f)) out.devicesCreated++;
    }
    // Fiches existantes : on ne remplit que ce qui est vide (site, adresse IP), jamais d'écrasement
    for (const x of complete) {
      const e = (await c.query("SELECT id, type, fields FROM entity WHERE id=$1 FOR UPDATE", [String(x?.id || "")])).rows[0];
      if (!e || e.type !== "infra") { out.skipped++; continue; }
      const add = {};
      if (x.site && !e.fields.site && (await siteOk(x.site))) add.site = s200(x.site, 80);
      if (x.ip && IPV4.test(String(x.ip)) && !e.fields.ip) add.ip = x.ip;
      if (!Object.keys(add).length) continue;
      await c.query("UPDATE entity SET fields = fields || $2::jsonb, version=version+1, updated_by=$3, updated_at=now() WHERE id=$1", [e.id, JSON.stringify(add), who]);
      out.completed++;
    }
    // Plan IP : dans l'Adressage du « Plan logique » de chaque site (privé à la personne qui reprend)
    for (const p of nets) {
      if (!(await siteOk(p?.site)) || !p.site || !Array.isArray(p.nets)) { out.skipped++; continue; }
      const list = p.nets.filter((n) => CIDR.test(String(n?.cidr || ""))).slice(0, 500).map((n) => ({ id: `net:${Math.random().toString(36).slice(2, 12)}`, cidr: n.cidr, vlan: s200(n.vlan, 20), name: s200(n.name, 120) }));
      if (!list.length) continue;
      const siteName = (await c.query("SELECT name FROM entity WHERE id=$1", [p.site])).rows[0].name;
      const d = (await c.query("SELECT id, graph FROM diagram WHERE kind='infrastructure' AND site=$1 AND owner=$2 AND deleted_at IS NULL AND coalesce(infra_view,'logique')='logique' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE", [p.site, owner])).rows[0];
      if (d) {
        const g = d.graph && Array.isArray(d.graph.nets) ? d.graph : { nodes: [], links: [], nets: [], ...(d.graph || {}) };
        const have = new Set(g.nets.map((n) => n.cidr));
        const fresh = list.filter((n) => !have.has(n.cidr));
        if (!fresh.length) continue;
        g.nets = [...g.nets, ...fresh];
        await c.query("UPDATE diagram SET graph=$2, generation=generation+1, updated_by=$3, updated_at=now() WHERE id=$1", [d.id, JSON.stringify(g), who]);
        out.netsAdded += fresh.length;
      } else {
        const id = `dgm-atl${Math.random().toString(36).slice(2, 12)}`;
        await c.query("INSERT INTO diagram (id, name, description, elements, files, created_by, updated_by, owner, published, kind, infra_view, site, graph) VALUES ($1,$2,$3,'[]'::jsonb,'{}'::jsonb,$4,$4,$5,false,'infrastructure','logique',$6,$7)", [id, `Plan logique : ${siteName}`.slice(0, 200), `${label} : plan IP`, who, owner, p.site, JSON.stringify({ nodes: [], links: [], nets: list })]);
        createdDiagrams.push(id);
        out.netsAdded += list.length;
      }
      out.plans++;
    }
    const r = (await c.query("INSERT INTO atlas_reprise (by, source, label, summary, created_entities, created_diagrams, snapshot) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, at", [who, s200(b.source, 60), label, out, created, createdDiagrams, snap])).rows[0];
    await audit(req, "import", "entity", null, { text: `Reprise d'Atlas (${s200(b.source, 60)}) : ${out.sitesCreated} sites créés, ${out.devicesCreated} fiches créées, ${out.completed} complétées, ${out.netsAdded} réseaux` }, "Reprise d'Atlas", c);
    return r;
  });
  res.json({ id: row.id, at: row.at, ...out });
}));

adminRouter.get("/atlas-reprises", wrap(async (req, res) => {
  const r = await q("SELECT id, at, by, source, label, summary, cardinality(created_entities) AS created, removed_at, removed_by, removed FROM atlas_reprise ORDER BY at DESC LIMIT 50");
  res.json(r.rows);
}));

/** Retirer une reprise : les fiches et sites qu'elle a créés et que personne n'a modifiés depuis */
adminRouter.post("/atlas-reprises/:id/retirer", wrap(async (req, res) => {
  const id = Number(req.params.id);
  const who = req.session.user.display_name || req.session.user.username;
  const result = await tx(async (c) => {
    const r = (await c.query("SELECT * FROM atlas_reprise WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (!r) throw Object.assign(new Error("Reprise introuvable"), { status: 404 });
    if (r.removed_at) throw Object.assign(new Error("Cette reprise a déjà été retirée"), { status: 409 });
    const rows = (await c.query("SELECT id, type, name, version FROM entity WHERE id = ANY($1)", [r.created_entities])).rows;
    let kill = rows.filter((e) => e.version === 1).map((e) => e.id);
    // Un site encore utilisé ailleurs (fiche ajoutée depuis, schéma importé ensuite) est gardé
    const sitesKill = rows.filter((e) => e.type === "site" && kill.includes(e.id)).map((e) => e.id);
    if (sitesKill.length) {
      const used = new Set([
        ...(await c.query("SELECT DISTINCT fields->>'site' AS s FROM entity WHERE NOT (id = ANY($1)) AND (fields->>'site') = ANY($2)", [kill, sitesKill])).rows.map((x) => x.s),
        ...(await c.query("SELECT DISTINCT site AS s FROM diagram WHERE deleted_at IS NULL AND site = ANY($1) AND NOT (id = ANY($2))", [sitesKill, r.created_diagrams])).rows.map((x) => x.s),
      ]);
      kill = kill.filter((id) => !used.has(id));
    }
    const kept = rows.length - kill.length;
    if (kill.length) {
      // Références vers ces fiches dans les autres (site d'un équipement complété, par exemple)
      const like = (await c.query("SELECT id, fields FROM entity WHERE NOT (id = ANY($1)) AND (fields->>'site') = ANY($1)", [kill])).rows;
      const set = new Set(kill);
      for (const e of like) {
        const f = { ...e.fields };
        for (const [k, v] of Object.entries(f)) {
          if (typeof v === "string" && set.has(v)) delete f[k];
          else if (Array.isArray(v) && v.some((x) => set.has(x))) f[k] = v.filter((x) => !set.has(x));
        }
        await c.query("UPDATE entity SET fields=$2, updated_at=now() WHERE id=$1", [e.id, f]);
      }
      await c.query("DELETE FROM relation WHERE from_id = ANY($1) OR to_id = ANY($1)", [kill]);
      await c.query("DELETE FROM entity WHERE id = ANY($1)", [kill]);
    }
    // « Plan logique » créé par la reprise, resté sans équipement et dont le site est retiré
    const dg = r.created_diagrams.length ? await c.query("UPDATE diagram SET deleted_at=now() WHERE id = ANY($1) AND deleted_at IS NULL AND site = ANY($2) AND coalesce(jsonb_array_length(graph->'nodes'), 0) = 0", [r.created_diagrams, kill]) : { rowCount: 0 };
    const removed = { deleted: kill.length, kept, diagrams: dg.rowCount };
    await c.query("UPDATE atlas_reprise SET removed_at=now(), removed_by=$2, removed=$3 WHERE id=$1", [id, who, removed]);
    await audit(req, "suppression", "entity", null, { text: `Reprise d'Atlas n° ${id} retirée : ${kill.length} fiches supprimées, ${kept} gardées car modifiées depuis` }, "Reprise d'Atlas", c);
    return removed;
  });
  res.json(result);
}));
