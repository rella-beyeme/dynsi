// =====================================================================
// Référentiel des directions et départements (point 41, validé le 8 décembre)
// ---------------------------------------------------------------------
// D'après l'organigramme de novembre 2026 seulement : 17 directions et
// 45 départements. Appliqué une fois au démarrage :
// - les équipes « Direction X » sont fusionnées dans leur direction ;
// - les 9 agences de détail forment un seul département ;
// - les filiales ne sont plus des départements : leurs fiches pointent vers
//   la direction des filiales, et la société du groupe devient utilisatrice ;
// - un service créé à la main au même nom qu'une entrée de la liste y est fusionné ;
// - toutes les références (fiches, liens, rattachements des utilisateurs) suivent.
// =====================================================================
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { q, tx } from "./db.js";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "seed", "org-ref.json");
export const ORG_REF = JSON.parse(fs.readFileSync(file, "utf8"));

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " et ")
    .replace(/\(dsi\)|^cellule |^direction /g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export async function applyOrgRef() {
  const cur = (await q("SELECT value FROM app_setting WHERE key='orgRef'")).rows[0]?.value;
  if (cur?.version >= ORG_REF.version) return;
  // Base neuve sans organigramme : rien à reprendre, le chargement initial suffit
  const any = Number((await q("SELECT count(*) FROM entity WHERE type='actor'")).rows[0].count);
  const summary = await tx(async (c) => {
    const keep = new Map(); // id → nom attendu
    for (const d of ORG_REF.directions) {
      keep.set(d.id, d.name);
      await c.query(
        `INSERT INTO entity (id, type, name, fields, source, created_by, updated_by) VALUES ($1,'actor',$2,$3,'import','Système','Système')
         ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, fields = entity.fields - 'parent' || '{"kind":"Direction"}'::jsonb, updated_at=now()`,
        [d.id, d.name, { kind: "Direction" }]
      );
      for (const p of d.departments) {
        keep.set(p.id, p.name);
        await c.query(
          `INSERT INTO entity (id, type, name, fields, source, created_by, updated_by) VALUES ($1,'actor',$2,$3,'import','Système','Système')
           ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, fields = entity.fields || EXCLUDED.fields, updated_at=now()`,
          [p.id, p.name, { kind: "Département", parent: d.id }]
        );
      }
    }
    // Ce qui doit disparaître : les fusions prévues, puis les services créés à la main au nom d'une entrée de la liste
    const map = new Map(Object.entries(ORG_REF.merge).map(([k, v]) => [k, v]));
    const byName = new Map([...keep].map(([id, n]) => [norm(n), id]));
    for (const d of ORG_REF.directions) byName.set(norm(d.name), d.id);
    const others = (await c.query("SELECT id, name, fields FROM entity WHERE type='actor' AND fields->>'kind' IN ('Direction','Équipe','Département','Service')")).rows;
    for (const a of others) {
      if (keep.has(a.id) || map.has(a.id)) continue;
      const hit = byName.get(norm(a.name));
      if (hit) map.set(a.id, { into: hit, company: null });
    }
    const existing = new Set((await c.query("SELECT id FROM entity WHERE id = ANY($1)", [[...map.keys()]])).rows.map((r) => r.id));
    for (const k of [...map.keys()]) if (!existing.has(k)) map.delete(k);
    if (!map.size) return { merged: 0, refs: 0 };

    // Références dans les champs des fiches
    let refs = 0;
    const like = [...map.keys()].map((k) => `%"${k}"%`);
    const rows = (await c.query("SELECT id, type, fields FROM entity WHERE fields::text LIKE ANY($1)", [like])).rows;
    for (const r of rows) {
      if (map.has(r.id)) continue;
      const f = { ...r.fields };
      const companies = new Set();
      for (const [k, v] of Object.entries(f)) {
        if (typeof v === "string" && map.has(v)) {
          const m = map.get(v);
          if (m.company) companies.add(m.company);
          f[k] = m.into;
        } else if (Array.isArray(v) && v.some((x) => typeof x === "string" && map.has(x))) {
          f[k] = [
            ...new Set(
              v.map((x) => {
                const m = typeof x === "string" ? map.get(x) : undefined;
                if (m?.company) companies.add(m.company);
                return m ? m.into : x;
              })
            ),
          ];
        }
      }
      // Une filiale n'est plus un département : la société du groupe devient utilisatrice
      if (r.type === "application" && companies.size) f.userEntities = [...new Set([...(f.userEntities || []), ...companies])];
      await c.query("UPDATE entity SET fields=$2, updated_at=now() WHERE id=$1", [r.id, f]);
      refs++;
    }
    for (const [from, m] of map) {
      await c.query("UPDATE relation SET from_id=$2 WHERE from_id=$1", [from, m.into]);
      await c.query("UPDATE relation SET to_id=$2 WHERE to_id=$1", [from, m.into]);
      await c.query("UPDATE app_user SET org_unit=$2 WHERE org_unit=$1", [from, m.into]);
      await c.query("UPDATE user_invite SET org_unit=$2 WHERE org_unit=$1", [from, m.into]);
      await c.query("DELETE FROM assessment WHERE entity_id=$1", [from]);
    }
    await c.query("DELETE FROM relation WHERE from_id=to_id");
    await c.query("DELETE FROM relation a USING relation b WHERE a.id > b.id AND a.kind=b.kind AND a.from_id=b.from_id AND a.to_id=b.to_id");
    await c.query("DELETE FROM entity WHERE id = ANY($1)", [[...map.keys()]]);
    return { merged: map.size, refs };
  });
  await q("INSERT INTO app_setting (key, value) VALUES ('orgRef', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()", [JSON.stringify({ version: ORG_REF.version })]);
  if (any)
    await q("INSERT INTO audit_log (username, action, target_label, detail) VALUES ('Système','import','Directions et départements', $1)", [
      { text: `Liste validée le 8 décembre : 17 directions, 45 départements. ${summary.merged} doublon(s) fusionné(s), ${summary.refs} fiche(s) rattachée(s) de nouveau.` },
    ]);
  console.log(`[org] directions et départements à jour (${summary.merged} doublon(s) fusionné(s), ${summary.refs} fiche(s) reprises)`);
}
