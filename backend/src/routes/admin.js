import express from "express";
import { q } from "../db.js";
import { audit } from "../audit.js";
import { requireRole } from "../security.js";
import { tx } from "../db.js";
import { cleanFields } from "./data.js";

const ACTION_FR = { login: "connexion", logout: "déconnexion", login_failed: "échec de connexion", login_refused: "connexion refusée" };
export const adminRouter = express.Router();
adminRouter.use(requireRole("admin"));
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

adminRouter.get("/users", wrap(async (req, res) => {
  res.json((await q("SELECT id, username, auth_source, display_name, email, role, role_locked, active, last_login_at, created_at FROM app_user ORDER BY active DESC, display_name")).rows);
}));

adminRouter.patch("/users/:id", wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.session.user.id) return res.status(400).json({ error: "Vous ne pouvez pas modifier vos propres droits" });
  const before = (await q("SELECT * FROM app_user WHERE id=$1", [id])).rows[0];
  if (!before) return res.status(404).json({ error: "Utilisateur introuvable" });
  const b = req.body || {};
  const role = ["admin", "editor", "business", "reader"].includes(b.role) ? b.role : before.role;
  const locked = typeof b.role_locked === "boolean" ? b.role_locked : before.role_locked;
  const active = typeof b.active === "boolean" ? b.active : before.active;
  const u = (await q("UPDATE app_user SET role=$2, role_locked=$3, active=$4 WHERE id=$1 RETURNING *", [id, role, locked, active])).rows[0];
  if (!active) await q(`DELETE FROM "session" WHERE sess->'user'->>'id' = $1`, [String(id)]);
  await audit(req, "droits", "app_user", id, { text: `rôle ${before.role}→${role}, figé ${locked}, actif ${active}`, before: { role: before.role, role_locked: before.role_locked, active: before.active } }, u.display_name || u.username);
  res.json(u);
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
const IMPORT_TYPES = ["application", "process", "infra", "data", "flow", "actor", "site", "vendor", "risk"];
const IMPORT_REL = ["supports", "hosted_on", "depends_on", "uses_data", "located_at", "responsible", "provided_by"];
const IMPORT_ID = /^[a-z]{2,6}-[A-Za-z0-9_-]{1,60}$/;

adminRouter.post("/import", wrap(async (req, res) => {
  const b = req.body || {};
  const ents = Object.values(b.entities || {});
  const rels = Array.isArray(b.relations) ? b.relations : [];
  if (!ents.length || ents.length > 20000 || rels.length > 50000) return res.status(400).json({ error: "Ce fichier n'est pas un export DynSI valide" });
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
