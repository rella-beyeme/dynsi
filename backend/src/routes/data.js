// =====================================================================
// API du référentiel, de la conformité, de la découverte et du Studio
// =====================================================================
import express from "express";
import crypto from "node:crypto";
import { q, tx } from "../db.js";
import { audit } from "../audit.js";
import { ROLES, BUSINESS_RELATIONS, DECLARANT_RELATIONS, canWriteType, ownPending, requireRole } from "../security.js";
import { config } from "../config.js";
import { HIDDEN_TYPES, actorMap, canPilot, canSeeMap, customReserved, effectiveScopes, keepDsi, ofMyDirection, readableTypes, stripDsi } from "../scopes.js";
import { INFRA_VIEWS, KINDS, LEVELS, SHARE_KINDS, accessMap, accessOf, activeUser, atLeast, drawsStudio, seesInfra, seesStudio } from "../diagrams.js";
import { runConnector } from "../connectors/index.js";
import { cleanAccess, costsOk, infraOk, keepFields, pageOk, validateOk, viewFields, writeOk } from "../access.js";

export const dataRouter = express.Router();

const TYPES = ["application", "process", "infra", "data", "flow", "actor", "site", "vendor", "risk", "device", "profile", "arrival"];
const ALT_STATUSES = ["Analysée", "Envisagée", "À prioriser", "En cours de déploiement", "Déployée"];
const RELATIONS = {
  supports: [["application"], ["process"]],
  hosted_on: [["application", "infra"], ["infra"]],
  depends_on: [["application"], ["application", "infra"]],
  uses_data: [["application"], ["data"]],
  located_at: [["infra"], ["site"]],
  responsible: [["actor"], ["application", "process", "infra", "data", "site", "vendor"]],
  provided_by: [["application", "infra"], ["vendor"]],
};
const ACTION_FR = { login: "connexion", logout: "déconnexion", login_failed: "échec de connexion", login_refused: "connexion refusée" };
const ID_RE = /^[a-z]{2,6}-[A-Za-z0-9_-]{1,60}$/;
const KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,40}$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const user = (req) => req.session.user;
const who = (req) => user(req).display_name || user(req).username;

/** Solutions de rechange : tableau d'objets à clés imposées. */
const ALT_KEYS = { name: 200, vendor: 200, hosting: 40, annualCost: "n", oneOffCost: "n", transitionWeeks: "n", difficulty: "n", dataMigration: 2000, training: 2000, pros: 2000, cons: 2000, status: 20 };
function cleanAlternatives(v) {
  if (!Array.isArray(v) || v.length > 20) throw new HttpError(400, "Solutions de rechange invalides");
  return v
    .filter((a) => a && typeof a === "object" && !Array.isArray(a))
    .map((a) => {
      const o = {};
      for (const [k, x] of Object.entries(a)) {
        const lim = ALT_KEYS[k];
        if (!lim || x === undefined || x === null || x === "") continue;
        if (lim === "n") {
          if (typeof x !== "number" || !Number.isFinite(x) || x < 0) throw new HttpError(400, `Valeur invalide pour « ${k} »`);
          o[k] = k === "difficulty" ? Math.min(5, Math.max(1, Math.round(x))) : x;
        } else o[k] = String(x).slice(0, lim);
      }
      if (o.status && !ALT_STATUSES.includes(o.status)) delete o.status;
      return o;
    })
    .filter((a) => a.name);
}
/** Champs tenus par le serveur (circuit déclaration → validation) */
const SERVER_FIELDS = ["validation", "validatedBy", "validatedAt", "declaredBy", "declaredByName", "review", "reviewBy", "reviewByName", "reviewAt", "reviewFields", "dsiQuestion", "dsiQuestionBy", "dsiQuestionAt", "dsiAnswer", "dsiAnswerAt"];
/** Fiche modifiée par un déclarant : la modification s'applique et la DSI la relit. */
function markForReview(fields, u, changed) {
  const prev = fields.review === "Question" ? fields.reviewFields || [] : [];
  Object.assign(fields, {
    review: fields.review === "Question" ? "Question" : "À revoir",
    reviewBy: u.username,
    reviewByName: u.display_name || u.username,
    reviewAt: new Date().toISOString(),
    reviewFields: [...new Set([...(fields.reviewFields || []), ...prev, ...changed])].slice(0, 60),
  });
}

/** Liste blanche des champs : clés simples, valeurs scalaires ou listes de chaînes. */
/** Profil de poste : « tâche → personne qui s'en occupe → e-mail » */
function cleanHandlers(v) {
  if (!Array.isArray(v) || v.length > 30) throw new HttpError(400, "Valeur invalide pour « handlers »");
  const s = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
  return v
    .filter((h) => h && typeof h === "object" && !Array.isArray(h))
    .map((h) => ({ task: s(h.task, 120), person: s(h.person, 120), email: s(h.email, 200) }))
    .filter((h) => h.task);
}

// Listes d'objets saisies dans les fiches : seules ces formes sont admises
const sx = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
/** Applications portées par une plateforme (WinDev, AS400…) */
function cleanAppList(v) {
  if (!Array.isArray(v) || v.length > 300) throw new HttpError(400, "Valeur invalide pour « hostedApps »");
  return v.filter(isObj).map((a) => ({ name: sx(a.name, 120), ...(a.critical === true ? { critical: true } : {}), ...(sx(a.users, 200) ? { users: sx(a.users, 200) } : {}) })).filter((a) => a.name);
}
/** Coût par société (point 44) */
function cleanCostSplit(v) {
  if (!Array.isArray(v) || v.length > 100) throw new HttpError(400, "Valeur invalide pour « costSplit »");
  return v.filter(isObj).map((r) => {
    const o = { entity: sx(r.entity, 200) };
    if (r.amount !== undefined && r.amount !== null && r.amount !== "") {
      if (typeof r.amount !== "number" || !Number.isFinite(r.amount) || r.amount < 0) throw new HttpError(400, "Montant invalide dans « Coût par société »");
      o.amount = r.amount;
    }
    return o;
  }).filter((r) => r.entity);
}
/** Hébergement par société (point 47) */
function cleanHostSplit(v) {
  if (!Array.isArray(v) || v.length > 50) throw new HttpError(400, "Valeur invalide pour « hostingBySociety »");
  return v.filter(isObj).map((r) => ({
    ...(sx(r.server, 200) ? { server: sx(r.server, 200) } : {}),
    ...(sx(r.serverName, 120) ? { serverName: sx(r.serverName, 120) } : {}),
    entities: Array.isArray(r.entities) ? r.entities.filter((x) => typeof x === "string" && x.length <= 200).slice(0, 100) : [],
  })).filter((r) => r.server || r.serverName || r.entities.length);
}
const OBJECT_LISTS = { alternatives: (v) => cleanAlternatives(v), handlers: (v) => cleanHandlers(v), hostedApps: cleanAppList, costSplit: cleanCostSplit, hostingBySociety: cleanHostSplit };

export function cleanFields(f) {
  if (f == null) return {};
  if (typeof f !== "object" || Array.isArray(f)) throw new HttpError(400, "Champs invalides");
  const out = {};
  for (const [k, v] of Object.entries(f)) {
    if (!KEY_RE.test(k)) throw new HttpError(400, `Champ « ${k} » invalide`);
    if (v === undefined || v === null || v === "") continue;
    if (OBJECT_LISTS[k]) out[k] = OBJECT_LISTS[k](v);
    else if (typeof v === "string") out[k] = v.slice(0, 4000);
    else if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean") out[k] = v;
    else if (Array.isArray(v) && v.length <= 300 && v.every((x) => typeof x === "string" && x.length <= 200)) out[k] = v;
    else throw new HttpError(400, `Valeur invalide pour « ${k} »`);
  }
  if (JSON.stringify(out).length > 65536) throw new HttpError(413, "Fiche trop volumineuse");
  return out;
}
const str = (v, max = 200) => (v == null || v === "" ? null : String(v).slice(0, max));

const mapEntity = (r) => ({ id: r.id, type: r.type, name: r.name, code: r.code || undefined, description: r.description || undefined, f: r.fields, source: r.source, createdAt: r.created_at, updatedAt: r.updated_at });

// ---------------------------------------------------------------------
// Chargement initial : l'état complet (quelques milliers d'objets au plus)
// ---------------------------------------------------------------------
dataRouter.get("/bootstrap", wrap(async (req, res) => {
  const [ents, rels, fws, reqs, asm, srcs, disc, ans, dgs, revs, views, aud, cfs, sets] = await Promise.all([
    q("SELECT * FROM entity"),
    q("SELECT id, kind, from_id, to_id, role FROM relation"),
    q("SELECT * FROM framework ORDER BY id"),
    q("SELECT * FROM requirement ORDER BY framework_id, ref"),
    q("SELECT * FROM assessment"),
    q("SELECT * FROM discovery_source ORDER BY id"),
    q("SELECT * FROM discovery_item ORDER BY last_seen DESC LIMIT 2000"),
    q("SELECT * FROM vendor_answer"),
    // Schémas : seulement ceux de la personne ou partagés avec elle (lot 3)
    accessMap(user(req)).then(async (acc) => ({ acc, rows: acc.size ? (await q("SELECT d.*, u.display_name AS owner_name FROM diagram d LEFT JOIN app_user u ON u.username = d.owner WHERE d.id = ANY($1) ORDER BY d.updated_at DESC", [[...acc.keys()]])).rows : [] })),
    q("SELECT diagram_id, n, at, author, comment, status, elements, linked_ids, source_revision FROM diagram_revision ORDER BY diagram_id, n"),
    q("SELECT * FROM saved_view ORDER BY created_at DESC"),
    q(`SELECT * FROM audit_log WHERE action NOT IN ('login','logout','login_failed','login_refused') ORDER BY at DESC LIMIT 500`),
    q("SELECT * FROM custom_field"),
    q("SELECT key, value FROM app_setting"),
  ]);
  const u = user(req);
  // Versions et partages des seuls schémas accessibles ; journal sans les schémas des autres
  const dgAccess = dgs.acc;
  revs.rows = revs.rows.filter((r) => dgAccess.has(r.diagram_id));
  const owned = dgs.rows.filter((d) => dgAccess.get(d.id) === "owner").map((d) => d.id);
  const shareRows = owned.length ? (await q("SELECT diagram_id, kind, principal, level FROM diagram_share WHERE diagram_id = ANY($1)", [owned])).rows : [];
  if (ROLES[u.role] < ROLES.admin) aud.rows = aud.rows.filter((a) => a.target_type !== "schéma" || dgAccess.has(a.target_id));
  // Processus et flux ne sont plus gérés (8 décembre) : gardés en base, plus envoyés
  {
    const hid = new Set(ents.rows.filter((r) => HIDDEN_TYPES.includes(r.type)).map((r) => r.id));
    ents.rows = ents.rows.filter((r) => !hid.has(r.id));
    rels.rows = rels.rows.filter((r) => !hid.has(r.from_id) && !hid.has(r.to_id));
  }
  // Contributeur métier : la cartographie et le pilotage, pas l'exploitation de la DSI
  // (parc, arrivées, profils de poste, découverte réseau)
  if (u.role === "business") {
    const hidden = new Set(["device", "profile", "arrival"]);
    ents.rows = ents.rows.filter((r) => !hidden.has(r.type));
    const seen = new Set(ents.rows.map((r) => r.id));
    rels.rows = rels.rows.filter((r) => seen.has(r.from_id) && seen.has(r.to_id));
    srcs.rows = [];
    disc.rows = [];
    aud.rows = aud.rows.filter((a) => !a.target_id || seen.has(a.target_id));
  }
  // Rôles et accès (28 décembre) : pages et droits réglés pour tout le rôle par l'administrateur
  if (u.access) {
    const hidden = new Set();
    if (!pageOk(u, "parc") || !infraOk(u)) hidden.add("device");
    if (!pageOk(u, "arrivees") || !infraOk(u)) ["profile", "arrival"].forEach((t) => hidden.add(t));
    if (!pageOk(u, "risques")) hidden.add("risk");
    if (hidden.size) {
      ents.rows = ents.rows.filter((r) => !hidden.has(r.type));
      const seen = new Set(ents.rows.map((r) => r.id));
      rels.rows = rels.rows.filter((r) => seen.has(r.from_id) && seen.has(r.to_id));
      aud.rows = aud.rows.filter((a) => !a.target_id || seen.has(a.target_id) || a.target_type === "schéma");
    }
    if (!costsOk(u)) ents.rows = ents.rows.map((r) => ({ ...r, fields: viewFields(u, r.fields, customReserved(cfs.rows, r.type)) }));
    if (!pageOk(u, "decouverte") || !infraOk(u)) {
      srcs.rows = [];
      disc.rows = [];
    }
    if (!pageOk(u, "conformite")) {
      for (const x of [reqs, asm, fws]) x.rows = [];
    }
    if (!pageOk(u, "fournisseurs")) ans.rows = [];
    if (!pageOk(u, "studio")) {
      dgs.rows = [];
      revs.rows = [];
    } else if (!infraOk(u)) {
      dgs.rows = dgs.rows.filter((d) => d.kind !== "infrastructure");
      const ok = new Set(dgs.rows.map((d) => d.id));
      revs.rows = revs.rows.filter((r) => ok.has(r.diagram_id));
    }
  }
  // Déclarant : seulement les données de ses périmètres, sans les coûts ni les contrats
  if (u.role === "declarant") {
    const sc = u.scopes || { solutions: "write" };
    const readable = readableTypes(sc);
    const actors = actorMap(ents.rows);
    // Les projets (statut « En projet ») restent à la DSI ; coût estimé et engagement visibles pour sa direction
    ents.rows = ents.rows
      .filter((r) => readable.has(r.type) && !(r.type === "application" && r.fields?.status === "En projet"))
      .map((r) => ({ ...r, fields: stripDsi(r.fields, r.type === "application" && ofMyDirection(actors, u, r.fields), customReserved(cfs.rows, r.type)) }));
    const seen = new Set(ents.rows.map((r) => r.id));
    rels.rows = rels.rows.filter((r) => seen.has(r.from_id) && seen.has(r.to_id));
    // Pilotage : référentiels de conformité et évaluations des objets visibles, en lecture
    if (canPilot(sc)) asm.rows = asm.rows.filter((a) => seen.has(a.entity_id));
    else {
      for (const x of [reqs, asm]) x.rows = [];
      fws.rows = [];
    }
    for (const x of [srcs, disc, ans]) x.rows = [];
    if (!canSeeMap(sc)) {
      dgs.rows = [];
      revs.rows = [];
      views.rows = [];
    }
    aud.rows = aud.rows.filter((a) => a.target_id && seen.has(a.target_id));
  }

  const vendorAnswers = {};
  for (const a of ans.rows) (vendorAnswers[a.vendor_id] ||= []).push({ questionId: a.question_id, answer: a.answer, evidence: a.evidence || undefined });
  const revByDiagram = {};
  for (const r of revs.rows)
    (revByDiagram[r.diagram_id] ||= []).push({ n: r.n, at: r.at, by: r.author, comment: r.comment || undefined, status: r.status, elements: r.elements, linkedIds: r.linked_ids, sourceRevision: r.source_revision ?? undefined });

  res.json({
    version: 3,
    me: user(req),
    currentUser: who(req),
    entities: Object.fromEntries(ents.rows.map((r) => [r.id, mapEntity(r)])),
    relations: rels.rows.map((r) => ({ id: r.id, kind: r.kind, from: r.from_id, to: r.to_id, role: r.role || undefined })),
    frameworks: fws.rows.map((f) => ({ id: f.id, name: f.name, version: f.version, editable: f.editable })),
    requirements: reqs.rows.map((r) => ({ id: r.id, frameworkId: r.framework_id, ref: r.ref, title: r.title, description: r.description || undefined, appliesTo: r.applies_to })),
    assessments: asm.rows.map((a) => ({ id: a.id, requirementId: a.requirement_id, entityId: a.entity_id, status: a.status, evidence: a.evidence || undefined, assessedAt: a.assessed_at, assessedBy: a.assessed_by })),
    discoverySources: srcs.rows.map((s) => ({ id: s.id, name: s.name, kind: s.kind, feeds: s.feeds, mode: s.mode, enabled: s.enabled, lastRun: s.last_run, note: s.last_error ? `Dernière erreur : ${s.last_error}` : s.note || undefined })),
    discovery: disc.rows.map((d) => ({ ...d.data, id: d.id, sourceId: d.source_id, kind: d.kind, label: d.label, status: d.status, matchedEntityId: d.matched_entity_id || undefined, firstSeen: d.first_seen, lastSeen: d.last_seen })),
    vendorAnswers,
    diagrams: dgs.rows.map((d) => ({
      id: d.id, name: d.name, description: d.description || undefined, elements: d.elements, files: d.files, updatedAt: d.updated_at, updatedBy: d.updated_by, generation: d.generation,
      owner: d.owner || undefined, ownerName: d.owner_name || d.owner || undefined, kind: d.kind, infraView: d.infra_view || undefined, access: dgAccess.get(d.id),
      site: d.site || undefined, graph: d.graph || undefined,
      shares: dgAccess.get(d.id) === "owner" ? shareRows.filter((x) => x.diagram_id === d.id).map((x) => ({ kind: x.kind, principal: x.principal, level: x.level })) : undefined,
      revisions: revByDiagram[d.id] || [],
    })),
    ai: !!(config.ai.url && config.ai.model),
    views: views.rows.map((v) => ({ ...v.params, id: v.id, name: v.name, createdBy: v.created_by, createdAt: v.created_at })),
    audit: aud.rows.map((a) => ({ id: String(a.id), at: a.at, by: a.username || "Système", action: ACTION_FR[a.action] || a.action, target: a.target_label || a.target_id || "", targetType: a.target_type || undefined, targetId: a.target_id || undefined, detail: a.detail?.text || undefined })),
    customFields: Object.fromEntries(cfs.rows.map((c) => [c.entity_type, c.fields])),
    settings: Object.fromEntries(sets.rows.filter((r) => SETTINGS.includes(r.key)).map((r) => [r.key, r.value])),
    // Administrateurs : personnes connectées sans accès, à qui donner un rôle
    pendingAccess:
      ROLES[u.role] >= ROLES.admin
        ? (await q("SELECT id, display_name, username, email, access_request, last_login_at FROM app_user WHERE role='guest' AND active ORDER BY last_login_at DESC NULLS LAST LIMIT 200")).rows
        : [],
  });
}));

// ---------------------------------------------------------------------
// Objets du référentiel
// ---------------------------------------------------------------------
dataRouter.put("/entities/:id", wrap(async (req, res) => {
  const id = req.params.id;
  if (!ID_RE.test(id)) throw new HttpError(400, "Identifiant invalide");
  const b = req.body || {};
  if (!TYPES.includes(b.type)) throw new HttpError(400, "Type d'objet inconnu");
  if (!canWriteType(user(req), b.type)) throw new HttpError(403, "Droits insuffisants pour ce type d'objet");
  const name = str(b.name, 200)?.trim();
  if (!name) throw new HttpError(400, "Le nom est obligatoire");
  const code = str(b.code, 50)?.trim().toUpperCase() || null;
  let fields = cleanFields(b.f ?? b.fields);
  for (const k of SERVER_FIELDS) delete fields[k];
  const u = user(req);
  if (HIDDEN_TYPES.includes(b.type)) throw new HttpError(400, "Les processus et les flux ne sont plus gérés dans DynMapSI");
  if (u.role === "declarant" && b.type === "application" && fields.status === "En projet") throw new HttpError(403, "Le statut « En projet » est réservé à la DSI");
  const source = ["manuel", "import", "découverte"].includes(b.source) ? b.source : "manuel";

  const out = await tx(async (c) => {
    const before = (await c.query("SELECT * FROM entity WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (before && before.type !== b.type) throw new HttpError(409, "Cet identifiant est déjà utilisé par un autre type d'objet");
    // Coûts et contrats réservés à la DSI : un déclarant ne les voit pas, ses envois sont ignorés
    if (u.role === "declarant") {
      if (before?.fields?.status === "En projet") throw new HttpError(403, "Cette fiche est un projet suivi par la DSI");
      const actors = actorMap((await c.query("SELECT id, type, fields FROM entity WHERE type='actor'")).rows);
      // Coût estimé et engagement : seulement si la solution concerne sa direction (avant ou après la modification)
      // Il ne modifie ces champs que s'il les voyait déjà : en ajoutant sa direction à une fiche
      // (point 109), il ne les a pas reçus, ils sont gardés tels quels
      const mineBefore = b.type === "application" && (!before || ofMyDirection(actors, u, before.fields));
      const mine = b.type === "application" && (mineBefore || ofMyDirection(actors, u, fields));
      const reserved = customReserved((await c.query("SELECT * FROM custom_field")).rows, b.type);
      fields = keepDsi(fields, before?.fields || {}, mineBefore, reserved);
      req._mine = mine;
      req._reserved = reserved;
    }
    // Rôles et accès : un contributeur qui ne voit pas les coûts ne les modifie pas
    if (!costsOk(u)) {
      req._reserved = customReserved((await c.query("SELECT * FROM custom_field")).rows, b.type);
      fields = keepFields(u, fields, before?.fields || {}, req._reserved);
    }
    if (before && before.type !== b.type) throw new HttpError(409, "Le type d'un objet ne peut pas changer");
    if (before && !canWriteType(u, before.type)) throw new HttpError(403, "Droits insuffisants");
    if (b.type === "application") {
      // Point 85 : le nom d'une solution déclarée ne change plus, sauf par un administrateur ;
      // l'ancien nom reste trouvable parmi les autres noms (point 86)
      if (before && before.name !== name) {
        if (ROLES[u.role] < ROLES.admin) throw new HttpError(403, "Le nom d'une solution ne se change plus après sa déclaration : demandez à un administrateur");
        const others = String(fields.otherNames || "").split(",").map((x) => x.trim()).filter(Boolean);
        if (!others.some((x) => x.toLowerCase() === before.name.toLowerCase())) fields.otherNames = [...others, before.name].join(", ").slice(0, 4000);
      }
      if (before) {
        for (const k of SERVER_FIELDS) if (before.fields?.[k] !== undefined) fields[k] = before.fields[k];
        // Un déclarant modifie une fiche existante : la modification s'applique, la DSI la relit
        if (u.role === "declarant" && !ownPending(u, before)) {
          const changed = Object.keys({ ...before.fields, ...fields }).filter((k) => !SERVER_FIELDS.includes(k) && JSON.stringify(before.fields[k]) !== JSON.stringify(fields[k]));
          if (before.name !== name) changed.unshift("nom");
          if (changed.length) markForReview(fields, u, changed);
        }
      } else if (u.role === "declarant") Object.assign(fields, { validation: "À valider", declaredBy: u.username, declaredByName: u.display_name || u.username });
      else fields.validation = "Validée";
      if (fields.parentSolution === id) throw new HttpError(400, "Une solution ne peut pas faire partie d'elle-même");
    }
    if (code) {
      const dup = (await c.query("SELECT name FROM entity WHERE upper(code)=$1 AND id<>$2", [code, id])).rows[0];
      if (dup) throw new HttpError(409, `Le code « ${code} » est déjà utilisé par « ${dup.name} »`);
    }
    let row;
    if (before) {
      row = (await c.query(
        `UPDATE entity SET name=$2, code=$3, description=$4, fields=$5, version=version+1, updated_by=$6, updated_at=now() WHERE id=$1 RETURNING *`,
        [id, name, code, str(b.description, 4000), fields, who(req)]
      )).rows[0];
      const changed = Object.keys({ ...before.fields, ...fields }).filter((k) => JSON.stringify(before.fields[k]) !== JSON.stringify(fields[k]));
      if (before.name !== name) changed.unshift("nom");
      if ((before.code || null) !== code) changed.push("code");
      if (changed.length)
        await audit(req, "modification", b.type, id, { text: `${u.role === "declarant" && fields.review ? "Modification par un déclarant, à revoir par la DSI. " : ""}Champs : ${changed.filter((k) => !SERVER_FIELDS.includes(k)).join(", ")}`, before: pick(before, changed), after: pick(row, changed) }, name, c);
    } else {
      row = (await c.query(
        `INSERT INTO entity (id, type, name, code, description, fields, source, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *`,
        [id, b.type, name, code, str(b.description, 4000), fields, u.role === "declarant" ? "manuel" : source, who(req)]
      )).rows[0];
      await audit(req, u.role === "declarant" ? "déclaration" : "création", b.type, id, { text: source !== "manuel" ? `Origine : ${source}` : undefined, after: row.fields }, name, c);
    }
    return row;
  });
  res.json(mapEntity(u.role === "declarant" ? { ...out, fields: stripDsi(out.fields, !!req._mine, req._reserved) } : { ...out, fields: viewFields(u, out.fields, req._reserved) }));
}));

function pick(row, keys) {
  const o = {};
  for (const k of keys) o[k] = k === "nom" ? row.name : k === "code" ? row.code : row.fields?.[k];
  return o;
}

// Fusionner deux fiches en doublon (DSI) : liens, références et champs vides repris, l'autre nom gardé
dataRouter.post("/entities/:id/merge", requireRole("editor"), wrap(async (req, res) => {
  if (!writeOk(user(req))) throw new HttpError(403, "Droits insuffisants");
  const into = String(req.body?.into || "");
  const id = req.params.id;
  if (!ID_RE.test(id) || !ID_RE.test(into) || id === into) throw new HttpError(400, "Fusion impossible");
  const out = await tx(async (c) => {
    const src = (await c.query("SELECT * FROM entity WHERE id=$1 FOR UPDATE", [id])).rows[0];
    const dst = (await c.query("SELECT * FROM entity WHERE id=$1 FOR UPDATE", [into])).rows[0];
    if (!src || !dst) throw new HttpError(404, "Fiche introuvable");
    if (src.type !== dst.type) throw new HttpError(400, "Deux fiches de types différents ne se fusionnent pas");
    const f = { ...dst.fields };
    for (const [k, v] of Object.entries(src.fields || {})) {
      if (SERVER_FIELDS.includes(k)) continue;
      const cur = f[k];
      if (Array.isArray(v) && Array.isArray(cur)) f[k] = [...new Set([...cur, ...v].map((x) => (typeof x === "object" ? JSON.stringify(x) : x)))].map((x) => (typeof x === "string" && x.startsWith("{") ? JSON.parse(x) : x));
      else if (cur === undefined || cur === null || cur === "" || (Array.isArray(cur) && !cur.length)) f[k] = v;
    }
    const names = new Set(String(f.otherNames || "").split(",").map((x) => x.trim()).filter(Boolean));
    names.add(src.name);
    for (const x of String(src.fields?.otherNames || "").split(",").map((y) => y.trim()).filter(Boolean)) names.add(x);
    names.delete(dst.name);
    f.otherNames = [...names].join(", ");
    // Liens : repris par la fiche gardée, sans doublon ni boucle
    await c.query("UPDATE relation SET from_id=$2 WHERE from_id=$1", [id, into]);
    await c.query("UPDATE relation SET to_id=$2 WHERE to_id=$1", [id, into]);
    await c.query("DELETE FROM relation WHERE from_id=to_id");
    await c.query("DELETE FROM relation a USING relation b WHERE a.id > b.id AND a.kind=b.kind AND a.from_id=b.from_id AND a.to_id=b.to_id");
    // Références dans les champs des autres fiches
    const refs = (await c.query("SELECT id, fields FROM entity WHERE id NOT IN ($1,$2) AND fields::text LIKE $3", [id, into, `%"${id}"%`])).rows;
    for (const r of refs) {
      const g = { ...r.fields };
      for (const [k, v] of Object.entries(g)) {
        if (v === id) g[k] = into;
        else if (Array.isArray(v) && v.includes(id)) g[k] = [...new Set(v.map((x) => (x === id ? into : x)))];
      }
      await c.query("UPDATE entity SET fields=$2, updated_at=now() WHERE id=$1", [r.id, g]);
    }
    await c.query("UPDATE app_user SET org_unit=$2 WHERE org_unit=$1", [id, into]);
    await c.query("UPDATE user_invite SET org_unit=$2 WHERE org_unit=$1", [id, into]);
    await c.query("UPDATE assessment SET entity_id=$2 WHERE entity_id=$1 AND NOT EXISTS (SELECT 1 FROM assessment a WHERE a.entity_id=$2 AND a.requirement_id=assessment.requirement_id)", [id, into]);
    await c.query("DELETE FROM assessment WHERE entity_id=$1", [id]);
    const row = (await c.query("UPDATE entity SET fields=$2, version=version+1, updated_by=$3, updated_at=now() WHERE id=$1 RETURNING *", [into, f, who(req)])).rows[0];
    await c.query("DELETE FROM entity WHERE id=$1", [id]);
    await audit(req, "fusion", dst.type, into, { text: `« ${src.name} » fusionnée dans « ${dst.name} »`, before: src.fields }, dst.name, c);
    return row;
  });
  res.json(mapEntity({ ...out, fields: viewFields(user(req), out.fields) }));
}));

dataRouter.delete("/entities/:id", wrap(async (req, res) => {
  await tx(async (c) => {
    const e = (await c.query("SELECT * FROM entity WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!e) throw new HttpError(404, "Objet introuvable");
    if (!canWriteType(user(req), e.type)) throw new HttpError(403, "Droits insuffisants");
    if (user(req).role === "declarant" && e.type === "application" && !ownPending(user(req), e)) throw new HttpError(403, "Seules vos déclarations en attente peuvent être retirées");
    // Références dans les champs (flux, risques, rattachements)
    const refs = (await c.query("SELECT id, type, fields FROM entity WHERE id<>$1 AND fields::text LIKE $2", [e.id, `%"${e.id}"%`])).rows;
    for (const r of refs) {
      const f = { ...r.fields };
      for (const [k, v] of Object.entries(f)) {
        if (v === e.id) delete f[k];
        else if (Array.isArray(v) && v.includes(e.id)) f[k] = v.filter((x) => x !== e.id);
      }
      if (r.type === "flow" && (!f.source || !f.target)) {
        await c.query("DELETE FROM entity WHERE id=$1", [r.id]);
        await audit(req, "suppression", "flow", r.id, { text: `Flux supprimé avec « ${e.name} »` }, r.id, c);
      } else await c.query("UPDATE entity SET fields=$2, updated_at=now() WHERE id=$1", [r.id, f]);
    }
    await c.query("DELETE FROM entity WHERE id=$1", [e.id]);
    await audit(req, "suppression", e.type, e.id, { text: "Objet supprimé (liens retirés)", before: { name: e.name, code: e.code, fields: e.fields } }, e.name, c);
  });
  res.json({ ok: true });
}));

/** Validation d'une déclaration par la DSI (contributeur ou administrateur). */
dataRouter.post("/entities/:id/validate", requireRole("editor"), wrap(async (req, res) => {
  if (!validateOk(user(req))) throw new HttpError(403, "La validation des déclarations n'est pas ouverte à votre rôle");
  const out = await tx(async (c) => {
    const e = (await c.query("SELECT * FROM entity WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!e) throw new HttpError(404, "Objet introuvable");
    if (e.type !== "application" || e.fields?.validation !== "À valider") throw new HttpError(409, "Cette fiche n'est pas en attente de validation");
    const fields = { ...e.fields, validation: "Validée", validatedBy: who(req), validatedAt: new Date().toISOString().slice(0, 10) };
    const row = (await c.query("UPDATE entity SET fields=$2, version=version+1, updated_by=$3, updated_at=now() WHERE id=$1 RETURNING *", [e.id, fields, who(req)])).rows[0];
    await audit(req, "validation", "application", e.id, { text: `Déclaration de ${e.fields.declaredByName || e.fields.declaredBy} validée` }, e.name, c);
    return row;
  });
  res.json(mapEntity({ ...out, fields: viewFields(user(req), out.fields) }));
}));

/** La DSI relit une modification de déclarant : « revue » (on efface la marque) ou question au déclarant. */
dataRouter.post("/entities/:id/review", requireRole("editor"), wrap(async (req, res) => {
  if (!validateOk(user(req))) throw new HttpError(403, "La relecture des déclarations n'est pas ouverte à votre rôle");
  const { action, text } = req.body || {};
  if (!["done", "question"].includes(action)) throw new HttpError(400, "Action inconnue");
  const question = str(text, 2000)?.trim();
  if (action === "question" && !question) throw new HttpError(400, "La question est vide");
  const out = await tx(async (c) => {
    const e = (await c.query("SELECT * FROM entity WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!e || e.type !== "application") throw new HttpError(404, "Fiche introuvable");
    const f = { ...e.fields };
    if (action === "done") {
      if (!f.review) throw new HttpError(409, "Cette fiche n'est pas à revoir");
      for (const k of ["review", "reviewBy", "reviewByName", "reviewAt", "reviewFields", "dsiQuestion", "dsiQuestionBy", "dsiQuestionAt", "dsiAnswer", "dsiAnswerAt"]) delete f[k];
    } else Object.assign(f, { review: "Question", dsiQuestion: question, dsiQuestionBy: who(req), dsiQuestionAt: new Date().toISOString(), dsiAnswer: undefined, dsiAnswerAt: undefined });
    const row = (await c.query("UPDATE entity SET fields=$2, version=version+1, updated_at=now() WHERE id=$1 RETURNING *", [e.id, JSON.parse(JSON.stringify(f))])).rows[0];
    await audit(req, action === "done" ? "validation" : "modification", "application", e.id, { text: action === "done" ? `Modification de ${e.fields.reviewByName || "un déclarant"} relue par la DSI` : `Question de la DSI : ${question}` }, e.name, c);
    return row;
  });
  res.json(mapEntity({ ...out, fields: viewFields(user(req), out.fields) }));
}));

/** Le déclarant répond à la question de la DSI ; la fiche repasse « à revoir ». */
dataRouter.post("/entities/:id/answer", wrap(async (req, res) => {
  const answer = str(req.body?.text, 2000)?.trim();
  if (!answer) throw new HttpError(400, "La réponse est vide");
  const u = user(req);
  const out = await tx(async (c) => {
    const e = (await c.query("SELECT * FROM entity WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!e || e.fields?.review !== "Question") throw new HttpError(409, "Aucune question en attente sur cette fiche");
    if (e.fields.reviewBy !== u.username && ROLES[u.role] < ROLES.editor) throw new HttpError(403, "La question s'adresse à une autre personne");
    const f = { ...e.fields, review: "À revoir", dsiAnswer: answer, dsiAnswerAt: new Date().toISOString() };
    const row = (await c.query("UPDATE entity SET fields=$2, version=version+1, updated_at=now() WHERE id=$1 RETURNING *", [e.id, f])).rows[0];
    await audit(req, "modification", "application", e.id, { text: `Réponse à la DSI : ${answer}` }, e.name, c);
    return row;
  });
  res.json(mapEntity({ ...out, fields: viewFields(user(req), out.fields) }));
}));

/** Veille du marché (DSI) : cherche les alternatives à une solution via le serveur IA configuré. */
dataRouter.post("/entities/:id/watch", requireRole("editor"), wrap(async (req, res) => {
  const e = (await q("SELECT * FROM entity WHERE id=$1 AND type='application'", [req.params.id])).rows[0];
  if (!e) throw new HttpError(404, "Solution introuvable");
  const prompt = watchPrompt(e);
  if (!config.ai.url || !config.ai.model) return res.status(501).json({ error: "Aucun serveur IA n'est configuré (AI_URL, AI_MODEL).", prompt });
  let text;
  try {
    const r = await fetch(`${config.ai.url}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(config.ai.key ? { Authorization: `Bearer ${config.ai.key}` } : {}) },
      body: JSON.stringify({ model: config.ai.model, temperature: 0.2, messages: [{ role: "system", content: "Tu es analyste des marchés logiciels pour la DSI d'un distributeur d'énergie français. Réponds en français, sans inventer : si tu n'es pas sûr d'un produit, dis-le." }, { role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    text = (await r.json())?.choices?.[0]?.message?.content?.trim();
  } catch (err) {
    throw new HttpError(502, `Le serveur IA n'a pas répondu : ${err.message}`);
  }
  if (!text) throw new HttpError(502, "Le serveur IA a renvoyé une réponse vide");
  const stamp = `Veille du ${new Date().toLocaleDateString("fr-FR")} (${config.ai.model}) :\n`;
  const fields = { ...e.fields, marketWatch: (stamp + text).slice(0, 4000) };
  const row = (await q("UPDATE entity SET fields=$2, version=version+1, updated_by=$3, updated_at=now() WHERE id=$1 RETURNING *", [e.id, fields, who(req)])).rows[0];
  await audit(req, "modification", "application", e.id, { text: "Veille du marché mise à jour (serveur IA)" }, e.name);
  res.json(mapEntity({ ...row, fields: viewFields(user(req), row.fields) }));
}));

function watchPrompt(e) {
  const f = e.fields || {};
  const known = (f.alternatives || []).map((a) => a.name).filter(Boolean);
  return [
    `Solution actuelle : ${e.name}${f.editor ? ` (éditeur : ${f.editor})` : ""}.`,
    f.solutionType ? `Type : ${[].concat(f.solutionType).join(", ")}.` : "",
    f.businessPurpose ? `Usage chez Dyneff : ${f.businessPurpose}` : "",
    f.hosting ? `Hébergement actuel : ${f.hosting}.` : "",
    f.realUsersUser || f.licensesTotal ? `Utilisateurs : environ ${f.realUsersUser || f.licensesTotal}.` : "",
    known.length ? `Alternatives déjà connues : ${known.join(", ")}.` : "",
    "Liste 3 à 6 solutions du marché qui pourraient la remplacer, en privilégiant les éditeurs européens. Pour chacune : nom, éditeur, mode (SaaS ou installé), ordre de grandeur de prix si connu, points forts, points faibles, difficulté de migration (1 à 5). Termine par les questions à poser aux éditeurs.",
  ].filter(Boolean).join("\n");
}

// ---------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------
dataRouter.post("/relations", wrap(async (req, res) => {
  const { id, kind, from, to, role } = req.body || {};
  if (!ID_RE.test(String(id || ""))) throw new HttpError(400, "Identifiant invalide");
  const meta = RELATIONS[kind];
  if (!meta) throw new HttpError(400, "Type de lien inconnu");
  const u = user(req);
  if (!writeOk(u)) throw new HttpError(403, "Droits insuffisants");
  if (ROLES[u.role] < ROLES.editor && !(u.role === "business" && BUSINESS_RELATIONS.includes(kind)) && u.role !== "declarant")
    throw new HttpError(403, "Droits insuffisants");
  const ents = (await q("SELECT id, type, name, fields FROM entity WHERE id = ANY($1)", [[from, to]])).rows;
  const a = ents.find((e) => e.id === from), b = ents.find((e) => e.id === to);
  if (!a || !b) throw new HttpError(404, "Objet introuvable");
  // Déclarant : liens depuis un objet de ses périmètres ; depuis une solution, les liens prévus pour les déclarants
  if (u.role === "declarant" && (!canWriteType(u, a.type) || !readableTypes(u.scopes).has(b.type) || (a.type === "application" && !DECLARANT_RELATIONS.includes(kind))))
    throw new HttpError(403, "Ce lien sort de vos périmètres");
  if (!meta[0].includes(a.type) || !meta[1].includes(b.type)) throw new HttpError(400, "Ce lien n'est pas autorisé entre ces types d'objets");
  await tx(async (c) => {
    await c.query("INSERT INTO relation (id, kind, from_id, to_id, role, created_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING", [id, kind, from, to, str(role, 60), who(req)]);
    if (u.role === "declarant" && a.type === "application" && !ownPending(u, a)) {
      const f = { ...a.fields };
      markForReview(f, u, ["liens"]);
      await c.query("UPDATE entity SET fields=$2, updated_at=now() WHERE id=$1", [a.id, f]);
    }
    await audit(req, "modification", a.type, a.id, { text: `Lien ajouté → ${b.name}${role ? ` (${role})` : ""}`, kind }, a.name, c);
  });
  res.json({ ok: true });
}));

dataRouter.delete("/relations/:id", wrap(async (req, res) => {
  const r = (await q("SELECT r.*, a.name an, a.type at, a.fields af, b.name bn FROM relation r JOIN entity a ON a.id=r.from_id JOIN entity b ON b.id=r.to_id WHERE r.id=$1", [req.params.id])).rows[0];
  if (!r) return res.json({ ok: true });
  const u = user(req);
  if (!writeOk(u)) throw new HttpError(403, "Droits insuffisants");
  const declarantOk = u.role === "declarant" && canWriteType(u, r.at) && (r.at !== "application" || DECLARANT_RELATIONS.includes(r.kind));
  if (ROLES[u.role] < ROLES.editor && !(u.role === "business" && BUSINESS_RELATIONS.includes(r.kind)) && !declarantOk) throw new HttpError(403, "Droits insuffisants");
  await tx(async (c) => {
    await c.query("DELETE FROM relation WHERE id=$1", [r.id]);
    if (u.role === "declarant" && r.at === "application" && !ownPending(u, { type: r.at, fields: r.af })) {
      const f = { ...r.af };
      markForReview(f, u, ["liens"]);
      await c.query("UPDATE entity SET fields=$2, updated_at=now() WHERE id=$1", [r.from_id, f]);
    }
    await audit(req, "modification", r.at, r.from_id, { text: `Lien retiré → ${r.bn}`, kind: r.kind }, r.an, c);
  });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// Conformité
// ---------------------------------------------------------------------
dataRouter.put("/assessments", wrap(async (req, res) => {
  if (!pageOk(user(req), "conformite")) throw new HttpError(403, "La page Conformité n'est pas ouverte à votre rôle");
  const { requirementId, entityId, status, evidence } = req.body || {};
  const e = (await q("SELECT type, name FROM entity WHERE id=$1", [entityId])).rows[0];
  const r = (await q("SELECT ref FROM requirement WHERE id=$1", [requirementId])).rows[0];
  if (!e || !r) throw new HttpError(404, "Exigence ou objet introuvable");
  if (!canWriteType(user(req), e.type) || user(req).role === "declarant") throw new HttpError(403, "Droits insuffisants");
  await tx(async (c) => {
    await c.query(
      `INSERT INTO assessment (id, requirement_id, entity_id, status, evidence, assessed_at, assessed_by) VALUES ($1,$2,$3,$4,$5, current_date, $6)
       ON CONFLICT (requirement_id, entity_id) DO UPDATE SET status=EXCLUDED.status, evidence=EXCLUDED.evidence, assessed_at=current_date, assessed_by=EXCLUDED.assessed_by`,
      ["asm-" + crypto.randomBytes(6).toString("hex"), requirementId, entityId, status, str(evidence, 2000), who(req)]
    );
    await audit(req, "conformité", e.type, entityId, { text: `${r.ref} → ${status}`, evidence: str(evidence, 2000) }, e.name, c);
  });
  res.json({ ok: true });
}));

dataRouter.post("/requirements", requireRole("editor"), wrap(async (req, res) => {
  if (!pageOk(user(req), "conformite") || !writeOk(user(req))) throw new HttpError(403, "La page Conformité n'est pas ouverte à votre rôle");
  const { id, frameworkId, ref, title, appliesTo } = req.body || {};
  const fw = (await q("SELECT editable FROM framework WHERE id=$1", [frameworkId])).rows[0];
  if (!fw?.editable) throw new HttpError(403, "Ce référentiel n'est pas modifiable");
  const types = (Array.isArray(appliesTo) ? appliesTo : []).filter((t) => TYPES.includes(t));
  await q("INSERT INTO requirement (id, framework_id, ref, title, applies_to) VALUES ($1,$2,$3,$4,$5)", [id, frameworkId, str(ref, 40), str(title, 500), types]);
  await audit(req, "création", "exigence", id, { text: `${ref} : ${title}` }, ref);
  res.json({ ok: true });
}));

dataRouter.put("/vendors/:id/answers", requireRole("editor"), wrap(async (req, res) => {
  if (!pageOk(user(req), "fournisseurs") || !writeOk(user(req))) throw new HttpError(403, "La page Fournisseurs n'est pas ouverte à votre rôle");
  const v = (await q("SELECT name FROM entity WHERE id=$1 AND type='vendor'", [req.params.id])).rows[0];
  if (!v) throw new HttpError(404, "Fournisseur introuvable");
  const answers = (Array.isArray(req.body?.answers) ? req.body.answers : []).slice(0, 50);
  await tx(async (c) => {
    for (const a of answers)
      await c.query(
        `INSERT INTO vendor_answer (vendor_id, question_id, answer, evidence, updated_by) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (vendor_id, question_id) DO UPDATE SET answer=EXCLUDED.answer, evidence=EXCLUDED.evidence, updated_by=EXCLUDED.updated_by, updated_at=now()`,
        [req.params.id, str(a.questionId, 20), a.answer, str(a.evidence, 1000), who(req)]
      );
    await audit(req, "conformité", "vendor", req.params.id, { text: "Questionnaire fournisseur mis à jour" }, v.name, c);
  });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// Découverte
// ---------------------------------------------------------------------
dataRouter.patch("/discovery/:id", requireRole("editor"), wrap(async (req, res) => {
  if (!pageOk(user(req), "decouverte") || !infraOk(user(req)) || !writeOk(user(req))) throw new HttpError(403, "La page Découverte n'est pas ouverte à votre rôle");
  const { status, matchedEntityId } = req.body || {};
  const r = (await q("UPDATE discovery_item SET status=$2, matched_entity_id=$3 WHERE id=$1 RETURNING label", [req.params.id, status, matchedEntityId || null])).rows[0];
  if (!r) throw new HttpError(404, "Élément introuvable");
  await audit(req, "découverte", "découverte", req.params.id, { text: `→ ${status}`, matchedEntityId }, r.label);
  res.json({ ok: true });
}));

dataRouter.post("/discovery/sources/:id/run", requireRole("editor"), wrap(async (req, res) => {
  if (!pageOk(user(req), "decouverte") || !infraOk(user(req)) || !writeOk(user(req))) throw new HttpError(403, "La page Découverte n'est pas ouverte à votre rôle");
  let n;
  try {
    n = await runConnector(req.params.id);
  } catch (e) {
    throw new HttpError(e.status || 502, `Collecte impossible : ${e.message}`);
  }
  await audit(req, "découverte", "source", req.params.id, { text: `${n} élément(s) collecté(s)` }, req.params.id);
  res.json({ count: n });
}));

// ---------------------------------------------------------------------
// Point 110 : un référent demande l'accès pour un collègue de sa direction.
// La demande attend la validation d'un administrateur (Paramètres → Accès préparés).
// ---------------------------------------------------------------------
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i;
dataRouter.post("/colleague-access", wrap(async (req, res) => {
  const u = user(req);
  if (u.role === "guest") throw new HttpError(403, "Droits insuffisants");
  const email = String(req.body?.email || "").trim().toLowerCase();
  const name = str(req.body?.name, 120);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, "Adresse e-mail invalide");
  const recent = Number((await q("SELECT count(*) FROM user_invite WHERE requested_by=$1 AND created_at > now() - interval '1 day'", [u.username])).rows[0].count);
  if (recent >= 20) throw new HttpError(429, "Trop de demandes aujourd'hui : contactez la DSI");
  if ((await q("SELECT 1 FROM app_user WHERE active AND role <> 'guest' AND (lower(email)=$1 OR lower(username)=$1)", [email])).rows.length) throw new HttpError(409, "Cette personne a déjà un accès");
  if ((await q("SELECT 1 FROM user_invite WHERE used_at IS NULL AND lower(email)=$1", [email])).rows.length) throw new HttpError(409, "Un accès est déjà préparé ou demandé pour cette adresse");
  // Le collègue reçoit le rôle déclarant, rattaché à la même direction que la personne qui demande
  const scopes = u.role === "declarant" ? u.scopes || {} : { solutions: "write" };
  const r = (await q(
    "INSERT INTO user_invite (email, display_name, role, scopes, note, created_by, org_unit, pending, requested_by) VALUES ($1,$2,'declarant',$3,$4,$5,$6,true,$5) RETURNING id",
    [email, name, scopes, `Demandé par ${u.display_name || u.username}`, u.username, u.org_unit || null]
  )).rows[0];
  await audit(req, "accès préparé", "user_invite", r.id, { text: `Demande d'accès pour un collègue, à valider par un administrateur` }, email);
  res.status(201).json({ ok: true });
}));

// ---------------------------------------------------------------------
// Schémas : privés, partagés par leur propriétaire, révisions immuables
// (lot 3, points 59 à 69 ; schémas d'infrastructure : point 68)
// ---------------------------------------------------------------------
const linked = (els) => [...new Set((els || []).filter((e) => !e.isDeleted).map((e) => e.customData?.refId).filter(Boolean))];
/** Plan d'infrastructure (format Atlas) : contrôle de forme ; le détail est vérifié dans le navigateur */
function cleanGraph(g) {
  if (g === undefined || g === null) return null;
  if (typeof g !== "object" || Array.isArray(g) || !Array.isArray(g.nodes) || !Array.isArray(g.links) || !Array.isArray(g.nets)) throw new HttpError(400, "Plan d'infrastructure invalide");
  if (g.nodes.length > 6000 || g.links.length > 20000 || g.nets.length > 6000) throw new HttpError(413, "Plan trop volumineux");
  const json = JSON.stringify(g);
  if (json.length > 8_000_000) throw new HttpError(413, "Plan trop volumineux");
  return json;
}
const KIND_FR = { applicatif: "Schéma applicatif", infrastructure: "Schéma d'infrastructure" };
const LEVEL_FR = { read: "consulter", write: "modifier" };

/** Le schéma et le droit de la personne dessus ; 404 si elle n'y a pas accès (son existence n'est pas révélée) */
async function diagramFor(req, min, c = null) {
  const level = await accessOf(user(req), req.params.id);
  if (!level) throw new HttpError(404, "Schéma introuvable ou non partagé avec vous");
  if (!atLeast(level, min)) throw new HttpError(403, min === "owner" ? "Seul le propriétaire du schéma peut faire cela" : "Ce schéma est partagé avec vous en lecture seule");
  const d = (await (c || { query: q }).query(`SELECT * FROM diagram WHERE id=$1 AND deleted_at IS NULL${c ? " FOR UPDATE" : ""}`, [req.params.id])).rows[0];
  if (!d) throw new HttpError(404, "Schéma introuvable");
  return { d, level };
}
const conflict = (d) => {
  const e = new HttpError(409, `${d.updated_by || "Une autre personne"} a enregistré ce schéma pendant que vous le modifiiez`);
  e.data = { code: "DIAGRAM_CONFLICT", generation: d.generation, updatedBy: d.updated_by, updatedAt: d.updated_at };
  return e;
};

dataRouter.put("/diagrams/:id", wrap(async (req, res) => {
  const u = user(req);
  if (!drawsStudio(u)) throw new HttpError(403, "Droits insuffisants");
  const id = req.params.id;
  if (!ID_RE.test(id)) throw new HttpError(400, "Identifiant invalide");
  const { name, description, files, generation, kind, infraView, site } = req.body || {};
  const elements = Array.isArray(req.body?.elements) ? req.body.elements : req.body?.graph ? [] : null;
  if (!elements) throw new HttpError(400, "Éléments invalides");
  const graph = cleanGraph(req.body?.graph);
  const existing = (await q("SELECT id, deleted_at FROM diagram WHERE id=$1", [id])).rows[0];
  if (existing?.deleted_at) throw new HttpError(409, "Schéma supprimé");
  if (existing) {
    const out = await tx(async (c) => {
      const { d } = await diagramFor(req, "write", c);
      // Point 69 : on n'écrase pas le travail d'une autre personne
      if (generation !== undefined && Number(generation) !== d.generation) throw conflict(d);
      return (await c.query("UPDATE diagram SET name=$2, description=$3, elements=$4, files=$5, updated_by=$6, updated_at=now(), generation=generation+1, graph=COALESCE($7::jsonb, graph) WHERE id=$1 RETURNING generation, updated_at", [id, str(name, 200) || "Sans titre", str(description, 1000), JSON.stringify(elements), files || {}, who(req), graph])).rows[0];
    });
    return res.json({ ok: true, generation: out.generation, updatedAt: out.updated_at });
  }
  const k = KINDS.includes(kind) ? kind : "applicatif";
  if (k === "infrastructure" && !seesInfra(u)) throw new HttpError(403, "Les schémas d'infrastructure sont réservés aux personnes qui ont accès à la page Infrastructure");
  const view = k === "infrastructure" ? (INFRA_VIEWS.includes(infraView) ? infraView : "logique") : null;
  const siteId = k === "infrastructure" ? str(site, 200) : null;
  if (siteId && !(await q("SELECT 1 FROM entity WHERE id=$1 AND type='site'", [siteId])).rows.length) throw new HttpError(400, "Site inconnu");
  // Point 59 : un nouveau schéma est privé, à son auteur
  await q("INSERT INTO diagram (id, name, description, elements, files, created_by, updated_by, owner, published, kind, infra_view, site, graph) VALUES ($1,$2,$3,$4,$5,$6,$6,$7,false,$8,$9,$10,$11)", [id, str(name, 200) || "Sans titre", str(description, 1000), JSON.stringify(elements), files || {}, who(req), u.username, k, view, siteId, graph]);
  await audit(req, "création", "schéma", id, { text: `${KIND_FR[k]}${view ? ` (${view})` : ""}, privé` }, name);
  res.json({ ok: true, generation: 0 });
}));

dataRouter.post("/diagrams/:id/revisions", wrap(async (req, res) => {
  if (!drawsStudio(user(req))) throw new HttpError(403, "Droits insuffisants");
  const { comment, status = "Brouillon", elements, generation } = req.body || {};
  if (!["Brouillon", "Validée"].includes(status)) throw new HttpError(400, "Statut invalide");
  if (status === "Validée" && (ROLES[user(req).role] < ROLES.editor || !str(comment))) throw new HttpError(400, "Une validation exige un commentaire et le rôle Contributeur");
  const rev = await tx(async (c) => {
    const { d } = await diagramFor(req, "write", c);
    if (Array.isArray(elements) && generation !== undefined && Number(generation) !== d.generation) throw conflict(d);
    const els = Array.isArray(elements) ? elements : d.elements;
    if (Array.isArray(elements)) await c.query("UPDATE diagram SET elements=$2, updated_at=now(), updated_by=$3, generation=generation+1 WHERE id=$1", [d.id, JSON.stringify(els), who(req)]);
    const json = JSON.stringify(els);
    const sha = crypto.createHash("sha256").update(json).digest("hex");
    const prev = (await c.query("SELECT max(n) m FROM diagram_revision WHERE diagram_id=$1", [d.id])).rows[0].m;
    const n = (prev || 0) + 1;
    const r = (await c.query(
      `INSERT INTO diagram_revision (diagram_id, n, author, comment, status, elements, linked_ids, source_revision, sha256) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING n, at, author AS by, comment, status, linked_ids, source_revision, sha256`,
      [d.id, n, who(req), str(comment, 500), status, json, linked(els), prev, sha]
    )).rows[0];
    await audit(req, status === "Validée" ? "validation" : "création", "schéma", d.id, { text: `${d.name} v${n}${comment ? " — " + comment : ""}`, sha256: sha }, `${d.name} v${n}`, c);
    return r;
  });
  res.json(rev);
}));

dataRouter.patch("/diagrams/:id/revisions/:n", requireRole("editor"), wrap(async (req, res) => {
  const { status } = req.body || {};
  if (!["Validée", "Archivée", "Obsolète"].includes(status)) throw new HttpError(400, "Statut invalide");
  await diagramFor(req, "write");
  const r = (await q("UPDATE diagram_revision SET status=$3 WHERE diagram_id=$1 AND n=$2 RETURNING n", [req.params.id, Number(req.params.n), status])).rows[0];
  if (!r) throw new HttpError(404, "Version introuvable");
  await audit(req, status === "Validée" ? "validation" : "modification", "schéma", req.params.id, { text: `v${r.n} → ${status}` }, `v${r.n}`);
  res.json({ ok: true });
}));

/** Ancienne publication « visible de tous » : remplacée par le partage (point 64) */
dataRouter.post("/diagrams/:id/publish", (req, res) => res.status(410).json({ error: "La publication est remplacée par le partage : ouvrez « Partager » sur le schéma" }));

/** Personnes à qui partager : actives, avec un rôle ; on indique qui a accès à la page Infrastructure */
dataRouter.get("/diagram-people", wrap(async (req, res) => {
  if (!drawsStudio(user(req))) throw new HttpError(403, "Droits insuffisants");
  const rows = (await q("SELECT username, display_name, role, scopes, scopes_groups, org_unit FROM app_user WHERE active AND role <> 'guest' ORDER BY display_name NULLS LAST, username")).rows;
  res.json(rows.map((r) => {
    const v = { ...r, scopes: r.role === "declarant" ? effectiveScopes(r) : undefined };
    return { username: r.username, name: r.display_name || r.username, unit: r.org_unit || undefined, infra: seesInfra(v), studio: seesStudio(v) };
  }));
}));

/** Partages d'un schéma : remplacés en bloc par son propriétaire (points 60, 61, 63, 68) */
dataRouter.put("/diagrams/:id/shares", wrap(async (req, res) => {
  const { d } = await diagramFor(req, "owner");
  const list = Array.isArray(req.body?.shares) ? req.body.shares : null;
  if (!list || list.length > 200) throw new HttpError(400, "Partages invalides");
  const clean = new Map();
  for (const s of list) {
    if (!s || !SHARE_KINDS.includes(s.kind) || !LEVELS.includes(s.level)) throw new HttpError(400, "Partage invalide");
    const principal = s.kind === "everyone" ? "" : str(s.principal, 200);
    if (s.kind !== "everyone" && !principal) throw new HttpError(400, "Partage invalide : destinataire manquant");
    if (s.kind === "user") {
      if (principal === d.owner) continue;
      const t = await activeUser(principal);
      if (!t || !t.active || t.role === "guest") throw new HttpError(400, `Personne inconnue ou désactivée : ${principal}`);
      const v = { ...t, scopes: t.role === "declarant" ? effectiveScopes(t) : undefined };
      if (d.kind === "infrastructure" && !seesInfra(v)) throw new HttpError(400, `${t.display_name || t.username} n'a pas accès à la page Infrastructure : un schéma d'infrastructure ne peut pas lui être partagé`);
    }
    if (s.kind === "unit" && !(await q("SELECT 1 FROM entity WHERE id=$1 AND type='actor'", [principal])).rows.length) throw new HttpError(400, "Direction, département ou équipe inconnu");
    clean.set(`${s.kind}:${principal}`, { kind: s.kind, principal, level: s.level });
  }
  const label = async (s) => s.kind === "everyone" ? "tout le monde" : s.kind === "user" ? ((await activeUser(s.principal))?.display_name || s.principal) : ((await q("SELECT name FROM entity WHERE id=$1", [s.principal])).rows[0]?.name || s.principal);
  await tx(async (c) => {
    const before = (await c.query("SELECT kind, principal, level FROM diagram_share WHERE diagram_id=$1", [d.id])).rows;
    const old = new Map(before.map((s) => [`${s.kind}:${s.principal}`, s]));
    for (const [k, s] of old) if (!clean.has(k)) {
      await c.query("DELETE FROM diagram_share WHERE diagram_id=$1 AND kind=$2 AND principal=$3", [d.id, s.kind, s.principal]);
      await audit(req, "modification", "schéma", d.id, { text: `Partage retiré : ${await label(s)}` }, d.name, c);
    }
    for (const [k, s] of clean) {
      const o = old.get(k);
      if (o && o.level === s.level) continue;
      await c.query("INSERT INTO diagram_share (diagram_id, kind, principal, level, created_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (diagram_id, kind, principal) DO UPDATE SET level=EXCLUDED.level", [d.id, s.kind, s.principal, s.level, user(req).username]);
      await audit(req, "modification", "schéma", d.id, { text: `${o ? "Partage modifié" : "Partagé"} : ${await label(s)}, pour ${LEVEL_FR[s.level]}` }, d.name, c);
    }
  });
  res.json({ ok: true });
}));

/**
 * Transfert de propriété (point 62) : par le propriétaire, ou par un administrateur
 * quand le compte du propriétaire est désactivé ou inconnu.
 */
dataRouter.post("/diagrams/:id/transfer", wrap(async (req, res) => {
  const u = user(req);
  const to = str(req.body?.to, 200);
  const d = (await q("SELECT d.*, u.active AS owner_active FROM diagram d LEFT JOIN app_user u ON u.username = d.owner WHERE d.id=$1 AND d.deleted_at IS NULL", [req.params.id])).rows[0];
  if (!d) throw new HttpError(404, "Schéma introuvable");
  const orphan = !d.owner || !d.owner_active;
  const byOwner = d.owner === u.username;
  if (!byOwner && !(orphan && ROLES[u.role] >= ROLES.admin)) throw new HttpError(byOwner ? 403 : 404, "Seul le propriétaire du schéma peut le transférer");
  const t = to && (await activeUser(to));
  if (!t || !t.active || t.role === "guest") throw new HttpError(400, "Choisissez une personne active");
  const v = { ...t, scopes: t.role === "declarant" ? effectiveScopes(t) : undefined };
  if (!drawsStudio(v)) throw new HttpError(400, `${t.display_name || t.username} ne peut pas dessiner de schéma`);
  if (d.kind === "infrastructure" && !seesInfra(v)) throw new HttpError(400, `${t.display_name || t.username} n'a pas accès à la page Infrastructure`);
  if (t.username === d.owner) return res.json({ ok: true });
  await tx(async (c) => {
    await c.query("UPDATE diagram SET owner=$2, updated_at=now() WHERE id=$1", [d.id, t.username]);
    // Le nouveau propriétaire n'a plus besoin d'un partage à son nom
    await c.query("DELETE FROM diagram_share WHERE diagram_id=$1 AND kind='user' AND principal=$2", [d.id, t.username]);
    await audit(req, "modification", "schéma", d.id, { text: `Propriété transférée${d.owner ? ` de ${d.owner}` : ""} à ${t.display_name || t.username}${byOwner ? "" : " par un administrateur (compte du propriétaire désactivé)"}` }, d.name, c);
  });
  res.json({ ok: true });
}));

/** Administrateurs : schémas dont le propriétaire n'est plus actif. Le nom seulement, jamais le contenu. */
dataRouter.get("/diagrams-orphans", requireRole("admin"), wrap(async (req, res) => {
  const r = await q(`SELECT d.id, d.name, d.kind, d.owner, d.updated_at, u.display_name AS owner_name
                       FROM diagram d LEFT JOIN app_user u ON u.username = d.owner
                      WHERE d.deleted_at IS NULL AND (d.owner IS NULL OR u.active IS DISTINCT FROM true)
                      ORDER BY d.updated_at DESC`);
  res.json(r.rows.map((x) => ({ id: x.id, name: x.name, kind: x.kind, owner: x.owner || undefined, ownerName: x.owner_name || x.owner || undefined, updatedAt: x.updated_at })));
}));

/** Lien direct sans accès (point 61) : on dit seulement à qui demander */
dataRouter.get("/diagrams/:id/owner", wrap(async (req, res) => {
  if (!seesStudio(user(req))) throw new HttpError(403, "Droits insuffisants");
  const r = (await q("SELECT u.display_name, d.owner FROM diagram d LEFT JOIN app_user u ON u.username = d.owner WHERE d.id=$1 AND d.deleted_at IS NULL", [req.params.id])).rows[0];
  if (!r) throw new HttpError(404, "Ce schéma n'existe pas ou a été supprimé");
  res.json({ ownerName: r.display_name || r.owner || "son auteur" });
}));

/** Suppression : son propriétaire seulement (point 61) */
dataRouter.delete("/diagrams/:id", wrap(async (req, res) => {
  const level = await accessOf(user(req), req.params.id);
  if (!level) return res.json({ ok: true });
  if (level !== "owner") throw new HttpError(403, "Seul le propriétaire du schéma peut le supprimer");
  const d = (await q("UPDATE diagram SET deleted_at=now(), updated_by=$2 WHERE id=$1 AND deleted_at IS NULL RETURNING name", [req.params.id, who(req)])).rows[0];
  if (d) await audit(req, "suppression", "schéma", req.params.id, { text: "Suppression logique : les versions restent conservées" }, d.name);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// Vues enregistrées et modèle de données
// ---------------------------------------------------------------------
const canSaveView = (u) => u.role !== "declarant" || canSeeMap(u.scopes || {});
dataRouter.put("/views/:id", wrap(async (req, res) => {
  if (!canSaveView(user(req))) throw new HttpError(403, "Droits insuffisants");
  const { name, ...params } = req.body || {};
  delete params.id; delete params.createdBy; delete params.createdAt;
  await q(`INSERT INTO saved_view (id, name, params, created_by) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, params=EXCLUDED.params`, [req.params.id, str(name, 200), params, who(req)]);
  res.json({ ok: true });
}));
dataRouter.delete("/views/:id", wrap(async (req, res) => {
  const u = user(req);
  // Une vue enregistrée se retire par son auteur, ou par la DSI
  const r = await q(ROLES[u.role] >= ROLES.editor ? "DELETE FROM saved_view WHERE id=$1" : "DELETE FROM saved_view WHERE id=$1 AND created_by=$2", ROLES[u.role] >= ROLES.editor ? [req.params.id] : [req.params.id, who(req)]);
  if (!r.rowCount) throw new HttpError(403, "Seul l'auteur de la vue ou la DSI peut la retirer");
  res.json({ ok: true });
}));

dataRouter.put("/custom-fields/:type", requireRole("admin"), wrap(async (req, res) => {
  if (!TYPES.includes(req.params.type)) throw new HttpError(400, "Type inconnu");
  // Champs personnalisés (point 19) : libellé, aide, format, choix, étape, visibilité ; « obligatoire » déconseillé
  const TYPES_CF = ["text", "textarea", "number", "money", "date", "bool", "select", "multiselect", "url"];
  const fields = (Array.isArray(req.body?.fields) ? req.body.fields : [])
    .filter((f) => f && KEY_RE.test(f.key) && String(f.label || "").trim())
    .slice(0, 60)
    .map((f) => ({
      key: f.key,
      label: String(f.label).trim().slice(0, 80),
      type: TYPES_CF.includes(f.type) ? f.type : "text",
      group: str(f.group, 60) || "Personnalisé",
      help: str(f.help, 400) || undefined,
      options: Array.isArray(f.options) ? f.options.map((o) => String(o).trim().slice(0, 80)).filter(Boolean).slice(0, 50) : undefined,
      visibility: ["all", "direction", "dsi"].includes(f.visibility) ? f.visibility : f.dsiOnly ? "dsi" : "all",
      required: f.required === true || undefined,
    }));
  await q("INSERT INTO custom_field (entity_type, fields) VALUES ($1,$2) ON CONFLICT (entity_type) DO UPDATE SET fields=EXCLUDED.fields", [req.params.type, JSON.stringify(fields)]);
  await audit(req, "modification", "modèle", req.params.type, { text: `${fields.length} champ(s) personnalisé(s)` }, `Modèle ${req.params.type}`);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// Réglages (administrateurs) : catalogue des types de matériel
// ---------------------------------------------------------------------
const SETTINGS = ["deviceCatalog", "collect", "modules", "messages", "roleAccess"];
/** Messages aux déclarants (18 décembre) : ceux que l'administrateur peut masquer ou réécrire */
const MESSAGE_IDS = ["collectDate", "adminNote", "formIntro", "formOptional", "formDsiBought", "formEndOfMain", "bulkRoundTable"];
const clip = (v, n) => (typeof v === "string" ? v.slice(0, n) : undefined);
const QSETS = ["poste", "mobile", "serveur", "stockage", "reseau", "terrain", "bureau", "aucune"];
function cleanCatalog(v) {
  if (!v || !Array.isArray(v.types)) throw new HttpError(400, "Catalogue invalide");
  const families = (Array.isArray(v.families) ? v.families : []).map((x) => clip(x, 80)).filter(Boolean).slice(0, 30);
  const seen = new Set();
  const types = [];
  for (const t of v.types.slice(0, 200)) {
    const name = clip(t?.name, 80)?.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    types.push({
      name,
      family: clip(t.family, 80) || "Autre",
      icon: /^[A-Za-z0-9]{1,40}$/.test(t.icon || "") ? t.icon : "Package",
      questions: QSETS.includes(t.questions) ? t.questions : "aucune",
      target: t.target === "infra" ? "infra" : "device",
      ...(t.target === "infra" ? { infraKind: clip(t.infraKind, 80) || "Serveur physique" } : {}),
      ...(t.favorite ? { favorite: true } : {}),
      ...(t.archived ? { archived: true } : {}),
    });
  }
  if (!types.length) throw new HttpError(400, "Le catalogue doit contenir au moins un type");
  return { version: 1, families, types, inventoryPrefix: (clip(v.inventoryPrefix, 20) || "").replace(/[^A-Za-z0-9_-]/g, "") };
}
dataRouter.put("/settings/:key", requireRole("admin"), wrap(async (req, res) => {
  const key = req.params.key;
  if (!SETTINGS.includes(key)) throw new HttpError(400, "Réglage inconnu");
  let value, text, label;
  if (key === "collect") {
    // Échéance de la collecte, affichée aux déclarants
    const d = String(req.body?.value?.deadline || "");
    const r = String(req.body?.value?.reviewSince || "");
    const t = String(req.body?.value?.target || "");
    for (const x of [d, r, t]) if (x && !/^\d{4}-\d{2}-\d{2}$/.test(x)) throw new HttpError(400, "Date invalide");
    value = { deadline: d || null, reviewSince: r || null, target: t || null };
    text = `Objectif : ${t || "aucun"} · échéance de collecte : ${d || "aucune"} · revue des outils depuis : ${r || "aucune"}`;
    label = "Collecte";
  } else if (key === "messages") {
    const v = req.body?.value && typeof req.body.value === "object" ? req.body.value : {};
    value = {};
    for (const id of MESSAGE_IDS) {
      const m = v[id];
      if (!m || typeof m !== "object") continue;
      const one = {};
      if (typeof m.off === "boolean") one.off = m.off;
      if (typeof m.text === "string" && m.text.trim() && id !== "collectDate") one.text = m.text.replace(/\r/g, "").slice(0, 600);
      if (Object.keys(one).length) value[id] = one;
    }
    text = clip(String(req.body?.detail || ""), 200) || "Messages aux déclarants modifiés";
    label = "Messages aux déclarants";
  } else if (key === "roleAccess") {
    // Rôles et accès (28 décembre) : pages et droits des contributeurs, réglés pour tout le rôle
    value = cleanAccess(req.body?.value);
    const NAMES = { editor: "Contributeur (DSI)", business: "Contributeur métier" };
    text = Object.entries(value).map(([r, a]) => `${NAMES[r]} : pages ${a.pages.join(", ") || "aucune"} ; coûts ${a.costs ? "oui" : "non"} ; infrastructure ${a.infra ? "oui" : "non"} ; modifier ${a.write ? "oui" : "non"} ; valider ${a.validate ? "oui" : "non"}`).join(" · ") || "Réglage d'origine";
    label = "Rôles et accès";
  } else if (key === "modules") {
    // Pages masquées (point 54) : Parc & PRA et Arrivées, données gardées en base
    value = { fleet: req.body?.value?.fleet === true };
    text = `Parc & PRA et Arrivées : ${value.fleet ? "affichées" : "masquées"}`;
    label = "Pages affichées";
  } else {
    value = cleanCatalog(req.body?.value);
    text = `Catalogue du matériel : ${value.types.length} type(s), ${value.families.length} famille(s)`;
    label = "Types de matériel";
  }
  await q("INSERT INTO app_setting (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(), updated_by=EXCLUDED.updated_by", [key, JSON.stringify(value), who(req)]);
  await audit(req, "modification", "modèle", key, { text }, label);
  res.json({ ok: true, value });
}));

/** Événements tracés côté client (exports). */
dataRouter.post("/events", wrap(async (req, res) => {
  const { action, target } = req.body || {};
  if (action !== "export") throw new HttpError(400, "Événement inconnu");
  await audit(req, "export", "export", null, { text: str(target, 200) }, str(target, 200));
  res.json({ ok: true });
}));

dataRouter.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.data || {}) });
  if (err?.code === "23505") return res.status(409).json({ error: "Doublon : cet élément existe déjà" });
  if (err?.code === "23503") return res.status(409).json({ error: "Référence invalide (objet lié introuvable)" });
  if (err?.code === "23514") return res.status(400).json({ error: "Valeur refusée par la base (contrôle d'intégrité)" });
  next(err);
});
