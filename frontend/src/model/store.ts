import { create } from "zustand";
import type { DB, Entity, EntityType, Relation, RelationKind, Assessment, DiscoveryItem, Diagram, SavedView, AuditEntry, FieldDef, VendorAnswer, Requirement } from "./types";
import { buildSeed } from "./seed";
import { buildStarter } from "./starter";
import { TYPES } from "./schema";
import { DEMO, api, ApiError, type Me } from "../api";

// =====================================================================
// État applicatif.
// - Mode serveur (production) : l'état est chargé depuis /api/bootstrap ;
//   chaque action met à jour l'écran immédiatement puis l'API, qui fait
//   foi (droits, contrôles, journal d'audit). En cas de refus, l'état est
//   rechargé depuis le serveur.
// - Mode démonstration (VITE_DEMO=true) : stockage navigateur.
// =====================================================================

const KEY = "dynsi.db.v4";

function emptyDB(): DB {
  return { version: 4, entities: {}, relations: [], frameworks: [], requirements: [], assessments: [], discoverySources: [], discovery: [], vendorAnswers: {}, diagrams: [], views: [], audit: [], customFields: {}, currentUser: "" };
}

function loadLocal(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const db = JSON.parse(raw) as DB;
      if (db.version === 4) return db;
    }
  } catch {
    /* stockage indisponible */
  }
  return buildStarter();
}

let saveTimer: any;
function persistLocal(db: DB) {
  if (!DEMO) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch {
      /* quota ou mode privé */
    }
  }, 300);
}

export const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
const now = () => new Date().toISOString();

interface Store {
  db: DB;
  me?: Me;
  ready: boolean;
  toast?: { msg: string; kind?: "ok" | "warn" | "err"; at: number };
  bootstrap(): Promise<void>;
  canWrite(type?: EntityType | "diagram" | "admin" | "validate"): boolean;
  canEdit(e?: Entity): boolean;
  role(): "superadmin" | "admin" | "editor" | "business" | "declarant" | "reader";
  username(): string;
  validateEntity(id: string): void;
  notify(msg: string, kind?: "ok" | "warn" | "err"): void;
  log(e: Omit<AuditEntry, "id" | "at" | "by">): void;
  upsertEntity(e: Partial<Entity> & { type: EntityType; name: string }, opts?: { silent?: boolean }): Entity;
  deleteEntity(id: string): void;
  addRelation(kind: RelationKind, from: string, to: string, role?: string): Relation | null;
  removeRelation(id: string): void;
  setAssessment(a: Omit<Assessment, "id"> & { id?: string }): void;
  addRequirement(r: Requirement): void;
  updateDiscovery(id: string, patch: Partial<DiscoveryItem>): void;
  addDiscovery(items: DiscoveryItem[], sourceId: string): void;
  runSource(sourceId: string): Promise<number>;
  saveVendorAnswers(vendorId: string, answers: VendorAnswer[]): void;
  upsertDiagram(d: Diagram): void;
  deleteDiagram(id: string): void;
  saveView(v: SavedView): void;
  deleteView(id: string): void;
  setCustomFields(type: EntityType, fields: FieldDef[]): void;
  setUser(name: string): void;
  reset(kind?: "starter" | "example"): void;
  importDB(db: DB): void;
}

export const useStore = create<Store>((set, get) => {
  const commit = (fn: (db: DB) => void) => {
    const db = structuredClone(get().db);
    fn(db);
    set({ db });
    persistLocal(db);
  };
  const audit = (db: DB, e: Omit<AuditEntry, "id" | "at" | "by">) => {
    db.audit.unshift({ id: uid("aud"), at: now(), by: db.currentUser, ...e });
    if (db.audit.length > 1000) db.audit.length = 1000;
  };
  /** Appel serveur après mise à jour locale ; resynchronise en cas d'échec. */
  const remote = (fn: () => Promise<any>) => {
    if (DEMO) return Promise.resolve();
    return fn().catch((e: ApiError) => {
      if (e.status === 401) return;
      get().notify(e.message || "Erreur serveur", "err");
      get().bootstrap();
    });
  };
  const entityBody = (e: Entity) => ({ type: e.type, name: e.name, code: e.code, description: e.description, f: e.f, source: e.source });

  return {
    db: DEMO ? loadLocal() : emptyDB(),
    ready: DEMO,
    async bootstrap() {
      if (DEMO) return;
      const data = await api.get("/api/bootstrap");
      const { me, ...db } = data;
      set({ db: db as DB, me, ready: true });
    },
    role() {
      return (DEMO ? get().db.demoRole || "admin" : get().me?.role || "reader") as any;
    },
    username() {
      return DEMO ? (get().db.demoRole === "declarant" ? "demo.declarant" : "demo." + (get().db.demoRole || "admin")) : get().me?.username || "";
    },
    canWrite(type) {
      const role = get().role();
      if (role === "admin" || role === "superadmin") return true;
      if (type === "admin") return false;
      if (role === "editor") return true;
      if (type === "validate") return false;
      if (role === "business") return !type || type === "diagram" || ["process", "actor", "data"].includes(type);
      if (role === "declarant") return !type || type === "application";
      return false;
    },
    canEdit(e) {
      if (!e) return false;
      const role = get().role();
      if (role === "admin" || role === "superadmin" || role === "editor") return true;
      if (role === "business") return ["process", "actor", "data"].includes(e.type);
      if (role === "declarant") return e.type === "application" && e.f.validation === "À valider" && e.f.declaredBy === get().username();
      return false;
    },
    validateEntity(id) {
      commit((d) => {
        const e = d.entities[id];
        if (!e) return;
        e.f = { ...e.f, validation: "Validée", validatedBy: d.currentUser, validatedAt: now().slice(0, 10) };
        audit(d, { action: "validation", target: e.name, targetType: e.type, targetId: id, detail: "Déclaration validée par la DSI" });
      });
      remote(() => api.post(`/api/entities/${encodeURIComponent(id)}/validate`));
    },
    notify(msg, kind = "ok") {
      set({ toast: { msg, kind, at: Date.now() } });
    },
    log(e) {
      commit((db) => audit(db, e));
      if (e.action === "import" || /export/i.test(e.target)) remote(() => api.post("/api/events", { action: "export", target: e.target }));
    },
    upsertEntity(input, opts) {
      let result!: Entity;
      commit((db) => {
        const existing = input.id ? db.entities[input.id] : undefined;
        if (existing) {
          const changed = Object.keys(input.f || {}).filter((k) => JSON.stringify(existing.f[k]) !== JSON.stringify(input.f![k]));
          if (input.name !== existing.name) changed.unshift("nom");
          result = { ...existing, ...input, f: { ...existing.f, ...(input.f || {}) }, updatedAt: now() };
          db.entities[existing.id] = result;
          if (!opts?.silent) audit(db, { action: "modification", target: result.name, targetType: result.type, targetId: result.id, detail: changed.length ? `Champs : ${changed.join(", ")}` : undefined });
        } else {
          if (input.type === "application") {
            const declarant = get().role() === "declarant";
            input = { ...input, f: { ...(input.f || {}), validation: declarant ? "À valider" : input.f?.validation || "Validée", ...(declarant ? { declaredBy: get().username(), declaredByName: db.currentUser } : {}) } };
          }
          const prefix = { application: "app", process: "pro", infra: "inf", data: "dat", flow: "flx", actor: "act", site: "site", vendor: "ven", risk: "rsk" }[input.type];
          result = { id: input.id || uid(prefix), source: "manuel", ...input, f: input.f || {}, createdAt: now(), updatedAt: now() } as Entity;
          db.entities[result.id] = result;
          if (!opts?.silent) audit(db, { action: "création", target: result.name, targetType: result.type, targetId: result.id, detail: result.source !== "manuel" ? `Origine : ${result.source}` : undefined });
        }
      });
      const saved = result;
      remote(() => api.put(`/api/entities/${encodeURIComponent(saved.id)}`, entityBody(saved)));
      return result;
    },
    deleteEntity(id) {
      commit((db) => {
        const e = db.entities[id];
        if (!e) return;
        delete db.entities[id];
        db.relations = db.relations.filter((r) => r.from !== id && r.to !== id);
        db.assessments = db.assessments.filter((a) => a.entityId !== id);
        for (const other of Object.values(db.entities)) {
          for (const [k, v] of Object.entries(other.f)) {
            if (v === id) other.f[k] = undefined;
            else if (Array.isArray(v) && v.includes(id)) other.f[k] = v.filter((x: string) => x !== id);
          }
        }
        for (const other of Object.values(db.entities)) {
          if (other.type === "flow" && (!other.f.source || !other.f.target)) delete db.entities[other.id];
        }
        audit(db, { action: "suppression", target: e.name, targetType: e.type, targetId: id });
      });
      remote(() => api.del(`/api/entities/${encodeURIComponent(id)}`));
    },
    addRelation(kind, from, to, role) {
      const db = get().db;
      if (from === to) return null;
      if (db.relations.some((r) => r.kind === kind && r.from === from && r.to === to && (r.role || "") === (role || ""))) return null;
      const rel: Relation = { id: uid("rel"), kind, from, to, role };
      commit((d) => {
        d.relations.push(rel);
        const a = d.entities[from], b = d.entities[to];
        audit(d, { action: "modification", target: a?.name || from, targetType: a?.type, targetId: from, detail: `Lien ajouté → ${b?.name || to}${role ? ` (${role})` : ""}` });
      });
      remote(() => api.post("/api/relations", rel));
      return rel;
    },
    removeRelation(id) {
      commit((d) => {
        const r = d.relations.find((x) => x.id === id);
        d.relations = d.relations.filter((x) => x.id !== id);
        if (r) {
          const a = d.entities[r.from], b = d.entities[r.to];
          audit(d, { action: "modification", target: a?.name || r.from, targetType: a?.type, targetId: r.from, detail: `Lien retiré → ${b?.name || r.to}` });
        }
      });
      remote(() => api.del(`/api/relations/${encodeURIComponent(id)}`));
    },
    setAssessment(a) {
      commit((d) => {
        const i = d.assessments.findIndex((x) => (a.id && x.id === a.id) || (x.requirementId === a.requirementId && x.entityId === a.entityId));
        const rec = { ...a, id: a.id || (i >= 0 ? d.assessments[i].id : uid("asm")), assessedAt: now().slice(0, 10), assessedBy: d.currentUser } as Assessment;
        if (i >= 0) d.assessments[i] = rec;
        else d.assessments.push(rec);
        const req = d.requirements.find((r) => r.id === a.requirementId);
        audit(d, { action: "conformité", target: d.entities[a.entityId]?.name || a.entityId, targetId: a.entityId, detail: `${req?.ref} → ${a.status}` });
      });
      remote(() => api.put("/api/assessments", { requirementId: a.requirementId, entityId: a.entityId, status: a.status, evidence: a.evidence }));
    },
    addRequirement(r) {
      commit((d) => {
        d.requirements.push(r);
        audit(d, { action: "création", target: `${r.ref} : ${r.title}`, targetType: "exigence" });
      });
      remote(() => api.post("/api/requirements", r));
    },
    updateDiscovery(id, patch) {
      commit((d) => {
        const i = d.discovery.findIndex((x) => x.id === id);
        if (i >= 0) d.discovery[i] = { ...d.discovery[i], ...patch };
        if (patch.status) audit(d, { action: "découverte", target: d.discovery[i].label, detail: `→ ${patch.status}` });
      });
      const it = get().db.discovery.find((x) => x.id === id);
      if (it) remote(() => api.patch(`/api/discovery/${encodeURIComponent(id)}`, { status: it.status, matchedEntityId: it.matchedEntityId || null }));
    },
    addDiscovery(items, sourceId) {
      commit((d) => {
        for (const it of items) {
          const ex = d.discovery.find((x) => x.label === it.label && x.sourceId === it.sourceId);
          if (ex) ex.lastSeen = it.lastSeen;
          else d.discovery.unshift(it);
        }
        const s = d.discoverySources.find((x) => x.id === sourceId);
        if (s) s.lastRun = now();
        audit(d, { action: "découverte", target: s?.name || sourceId, detail: `${items.length} élément(s) collecté(s)` });
      });
    },
    async runSource(sourceId) {
      const r = await api.post(`/api/discovery/sources/${encodeURIComponent(sourceId)}/run`);
      await get().bootstrap();
      return r.count as number;
    },
    saveVendorAnswers(vendorId, answers) {
      commit((d) => {
        d.vendorAnswers[vendorId] = answers;
        audit(d, { action: "conformité", target: d.entities[vendorId]?.name || vendorId, targetId: vendorId, detail: "Questionnaire fournisseur mis à jour" });
      });
      remote(() => api.put(`/api/vendors/${encodeURIComponent(vendorId)}/answers`, { answers }));
    },
    upsertDiagram(dg) {
      const prev = get().db.diagrams.find((x) => x.id === dg.id);
      commit((d) => {
        const i = d.diagrams.findIndex((x) => x.id === dg.id);
        if (i >= 0) d.diagrams[i] = dg;
        else {
          d.diagrams.unshift(dg);
          audit(d, { action: "création", target: dg.name, targetType: "schéma", targetId: dg.id });
        }
      });
      if (dg.pendingSkeleton && !dg.elements.length) return; // converti à l'ouverture du Studio
      remote(async () => {
        const prevRevs = prev?.revisions || [];
        const added = dg.revisions.filter((r) => !prevRevs.some((p) => p.n === r.n));
        if (!added.length) await api.put(`/api/diagrams/${encodeURIComponent(dg.id)}`, { name: dg.name, description: dg.description, elements: dg.elements, files: dg.files || {} });
        // Nouvelle version : le serveur numérote, horodate et scelle (SHA-256)
        for (const r of added) {
          await api.put(`/api/diagrams/${encodeURIComponent(dg.id)}`, { name: dg.name, description: dg.description, elements: dg.elements, files: dg.files || {} });
          await api.post(`/api/diagrams/${encodeURIComponent(dg.id)}/revisions`, { comment: r.comment, status: r.status, elements: r.elements });
        }
        // Changements de statut
        for (const r of dg.revisions) {
          const p = prevRevs.find((x) => x.n === r.n);
          if (p && p.status !== r.status) await api.patch(`/api/diagrams/${encodeURIComponent(dg.id)}/revisions/${r.n}`, { status: r.status });
        }
        if (added.length) await get().bootstrap();
      });
    },
    deleteDiagram(id) {
      commit((d) => {
        const dg = d.diagrams.find((x) => x.id === id);
        d.diagrams = d.diagrams.filter((x) => x.id !== id);
        if (dg) audit(d, { action: "suppression", target: dg.name, targetType: "schéma" });
      });
      remote(() => api.del(`/api/diagrams/${encodeURIComponent(id)}`));
    },
    saveView(v) {
      commit((d) => {
        d.views = [v, ...d.views.filter((x) => x.id !== v.id)];
      });
      remote(() => api.put(`/api/views/${encodeURIComponent(v.id)}`, v));
    },
    deleteView(id) {
      commit((d) => {
        d.views = d.views.filter((x) => x.id !== id);
      });
      remote(() => api.del(`/api/views/${encodeURIComponent(id)}`));
    },
    setCustomFields(type, fields) {
      commit((d) => {
        d.customFields[type] = fields;
        audit(d, { action: "modification", target: `Modèle « ${TYPES[type].label} »`, detail: `${fields.length} champ(s) personnalisé(s)` });
      });
      remote(() => api.put(`/api/custom-fields/${type}`, { fields }));
    },
    setUser(name) {
      const roles: Record<string, DB["demoRole"]> = { "Rémi (Méthodes & Process)": "admin", "Raphaël (Infrastructure)": "editor", "Contributeur Qualité": "business", "Référent GazElec (déclarant)": "declarant", Lecteur: "reader" };
      commit((d) => {
        d.currentUser = name;
        d.demoRole = roles[name] || "reader";
      });
    },
    reset(kind = "starter") {
      const db = kind === "example" ? buildSeed() : buildStarter();
      set({ db });
      persistLocal(db);
    },
    importDB(db) {
      set({ db });
      persistLocal(db);
    },
  };
});

export const byType = (db: DB, t: EntityType) => Object.values(db.entities).filter((e) => e.type === t).sort((a, b) => a.name.localeCompare(b.name, "fr"));
export const ent = (db: DB, id?: string) => (id ? db.entities[id] : undefined);
