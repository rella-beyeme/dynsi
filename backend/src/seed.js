// Données de référence (référentiels de conformité, sources de découverte)
// et, si SEED_DEMO=true sur une base vide, le jeu de démonstration fictif.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { q, tx } from "./db.js";
import { config } from "./config.js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "seed");
const demo = JSON.parse(fs.readFileSync(path.join(dir, "demo.json"), "utf8"));
/** Organigramme Dyneff (nov. 2026) et sociétés du groupe (organigramme juridique du 09/06/2026) */
const org = JSON.parse(fs.readFileSync(path.join(dir, "org.json"), "utf8"));
/** Référentiel de départ : outils cités par la DSI + fonctions à outiller, tous « À valider » */
const starter = JSON.parse(fs.readFileSync(path.join(dir, "starter.json"), "utf8"));

export async function seed() {
  await tx(async (c) => {
    for (const f of demo.frameworks) await c.query("INSERT INTO framework (id, name, version, editable) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING", [f.id, f.name, f.version, f.editable]);
    for (const r of demo.requirements) await c.query("INSERT INTO requirement (id, framework_id, ref, title, applies_to) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING", [r.id, r.frameworkId, r.ref, r.title, r.appliesTo]);
    for (const s of demo.discoverySources)
      await c.query("INSERT INTO discovery_source (id, name, kind, feeds, mode, enabled, note) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING", [s.id, s.name, s.kind, s.feeds, s.mode, s.id === "src-csv" || s.id === "src-sonde", s.note || null]);
  });

  const empty = Number((await q("SELECT count(*) FROM entity")).rows[0].count) === 0;
  if (config.seedDemo && empty) await seedDemo();
  if (config.seedOrg) await seedOrg();
  if (config.seedStarter && !config.seedDemo) await seedStarter();
}

/** Charge le référentiel de départ une seule fois, sur une base sans aucune solution. */
async function seedStarter() {
  const has = Number((await q("SELECT count(*) FROM entity WHERE type='application'")).rows[0].count) > 0;
  if (has) return;
  const ents = Object.values(starter.entities).filter((e) => !/^(dir|org|ent)-/.test(e.id));
  console.log(`[seed] chargement du référentiel de départ (${ents.length} objets à confirmer)`);
  await tx(async (c) => {
    for (const e of ents.sort((a, b) => (a.type === "flow") - (b.type === "flow")))
      await c.query("INSERT INTO entity (id, type, name, code, description, fields, source, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,'import','Système','Système') ON CONFLICT (id) DO NOTHING", [e.id, e.type, e.name, e.code || null, e.description || null, e.f]);
    for (const r of starter.relations)
      await c.query("INSERT INTO relation (id, kind, from_id, to_id, role, created_by) SELECT $1,$2,$3,$4,$5,'Système' WHERE EXISTS (SELECT 1 FROM entity WHERE id=$3) AND EXISTS (SELECT 1 FROM entity WHERE id=$4) ON CONFLICT DO NOTHING", [r.id, r.kind, r.from, r.to, r.role || null]);
    await c.query("INSERT INTO audit_log (username, action, target_label, detail) VALUES ('Système','import','Référentiel de départ', $1)", [{ text: `${ents.length} objets, à confirmer en atelier` }]);
  });
}

/** Charge l'organigramme une seule fois : ensuite, il vit dans le référentiel (modifiable, historisé). */
async function seedOrg() {
  const done = Number((await q("SELECT count(*) FROM entity WHERE id LIKE 'dir-%' OR id LIKE 'ent-%'")).rows[0].count) > 0;
  if (done) return;
  console.log(`[seed] chargement de l'organigramme Dyneff (${org.length} services et sociétés)`);
  await tx(async (c) => {
    for (const e of org)
      await c.query("INSERT INTO entity (id, type, name, fields, source, created_by, updated_by) VALUES ($1,'actor',$2,$3,'import','Système','Système') ON CONFLICT (id) DO NOTHING", [e.id, e.name, e.f]);
    await c.query("INSERT INTO audit_log (username, action, target_label, detail) VALUES ('Système','import','Organigramme et sociétés du groupe', $1)", [{ text: `${org.length} services et sociétés` }]);
  });
}

async function seedDemo() {
  console.log("[seed] chargement du jeu de démonstration (données fictives)");
  await tx(async (c) => {
    // insertion sans contrainte d'ordre : flux en dernier
    const ents = Object.values(demo.entities).sort((a, b) => (a.type === "flow") - (b.type === "flow"));
    for (const e of ents)
      await c.query("INSERT INTO entity (id, type, name, code, description, fields, source, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'Démo','Démo')", [e.id, e.type, e.name, e.code || null, e.description || null, e.f, e.source || "manuel"]);
    for (const r of demo.relations) await c.query("INSERT INTO relation (id, kind, from_id, to_id, role, created_by) VALUES ($1,$2,$3,$4,$5,'Démo') ON CONFLICT DO NOTHING", [r.id, r.kind, r.from, r.to, r.role || null]);
    for (const a of demo.assessments) await c.query("INSERT INTO assessment (id, requirement_id, entity_id, status, evidence, assessed_at, assessed_by) VALUES ($1,$2,$3,$4,$5,$6,$7)", [a.id, a.requirementId, a.entityId, a.status, a.evidence || null, a.assessedAt, a.assessedBy]);
    for (const d of demo.discovery) {
      const { id, sourceId, kind, label, status, firstSeen, lastSeen, matchedEntityId, ...data } = d;
      await c.query("INSERT INTO discovery_item (id, source_id, kind, label, data, status, first_seen, last_seen) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [id, sourceId, kind, label, data, status, firstSeen, lastSeen]);
    }
    for (const [vid, answers] of Object.entries(demo.vendorAnswers))
      for (const a of answers) await c.query("INSERT INTO vendor_answer (vendor_id, question_id, answer, evidence, updated_by) VALUES ($1,$2,$3,$4,'Démo')", [vid, a.questionId, a.answer, a.evidence || null]);
    for (const v of demo.views) {
      const { id, name, createdBy, createdAt, ...params } = v;
      await c.query("INSERT INTO saved_view (id, name, params, created_by) VALUES ($1,$2,$3,$4)", [id, name, params, createdBy]);
    }
    for (const [t, f] of Object.entries(demo.customFields)) await c.query("INSERT INTO custom_field (entity_type, fields) VALUES ($1,$2) ON CONFLICT DO NOTHING", [t, JSON.stringify(f)]);
    await c.query("INSERT INTO audit_log (username, action, target_label, detail) VALUES ('Système','import','Jeu de démonstration chargé', $1)", [{ text: "Données fictives" }]);
  });
}
