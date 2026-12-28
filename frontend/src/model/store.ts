import { create } from "zustand";
import type { DB, Entity, EntityType, Relation, RelationKind, Assessment, DiscoveryItem, Diagram, DiagramAccess, DiagramShare, InfraGraph, SavedView, AuditEntry, FieldDef, VendorAnswer, Requirement } from "./types";
import { buildSeed } from "./seed";
import { buildStarter } from "./starter";
import { TYPES } from "./schema";
import { DEMO, api, ApiError, type Me } from "../api";
import { migrateDB, migrateSchemas } from "./migrate";
import { localAccess } from "./diagrams";
import { catalogOf, setCurrentCatalog, type DeviceCatalog } from "./catalog";
import { mergeScopes, readable, writable, has, type Scopes } from "./scopes";
import { accessOf, type RoleAccess, type RoleAccessSettings } from "./access";

// =====================================================================
// État applicatif.
// - Mode serveur (production) : l'état est chargé depuis /api/bootstrap ;
//   chaque action met à jour l'écran immédiatement puis l'API, qui fait
//   foi (droits, contrôles, journal d'audit). En cas de refus, l'état est
//   rechargé depuis le serveur.
// - Mode démonstration (VITE_DEMO=true) : stockage navigateur.
// =====================================================================

const KEY = "dynmapsi.db.v5";
const OLD_KEY = "dynsi.db.v4";

function emptyDB(): DB {
  return { version: 5, entities: {}, relations: [], frameworks: [], requirements: [], assessments: [], discoverySources: [], discovery: [], vendorAnswers: {}, diagrams: [], views: [], audit: [], customFields: {}, currentUser: "" };
}

function loadLocal(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const db = JSON.parse(raw) as DB;
      if (db.version === 5) return migrateSchemas(db);
    }
    // Données saisies dans l'ancienne démo DynSI : reprises au nouveau format
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const db = JSON.parse(old) as DB;
      if (db.version === 4) return migrateDB(db);
    }
  } catch {
    /* stockage indisponible */
  }
  return migrateDB(buildStarter());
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
  role(): "superadmin" | "admin" | "editor" | "business" | "declarant" | "guest";
  /** Périmètres effectifs du déclarant (vide pour les autres rôles) */
  scopes(): Scopes;
  /** Ce que l'utilisateur peut consulter (déclarant : selon ses périmètres) */
  canRead(type: EntityType): boolean;
  /** DSI : contributeur, administrateur (pas les rôles métier ni l'équipe infra) */
  isDsi(): boolean;
  reviewEntity(id: string, action: "done" | "question", text?: string): void;
  answerQuestion(id: string, text: string): void;
  watchMarket(id: string): Promise<{ ok: boolean; prompt?: string; error?: string }>;
  /** Lot 3 : identité de la personne pour les schémas (en démonstration, son nom) */
  diagramMe(): string;
  /** Schémas que la personne peut ouvrir, avec son droit */
  myDiagrams(): (Diagram & { access: DiagramAccess })[];
  setDiagramShares(id: string, shares: DiagramShare[]): Promise<boolean>;
  transferDiagram(id: string, to: string, toName?: string): Promise<boolean>;
  /** Plan d'infrastructure enregistré par l'éditeur Atlas : mis à jour ici sans nouvel envoi */
  setDiagramGraph(id: string, graph: InfraGraph, generation: number, updatedAt?: string): void;
  /** Schéma rechargé après un conflit d'enregistrement (point 69) */
  diagramReload: Record<string, number>;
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
  /** Saisie en masse (parc) : une seule mise à jour de l'écran, envois dans l'ordre */
  createMany(inputs: (Partial<Entity> & { type: EntityType; name: string })[], label: string): Entity[];
  /** Administrateurs : catalogue des types de matériel */
  /** Échéance de la collecte (point 12) et début de la revue périodique des outils (point 34) */
  setCollect(v: { deadline?: string; reviewSince?: string; target?: string }): void;
  /** Messages aux déclarants : masquer, afficher ou réécrire un encadré */
  setMessage(id: string, v: { off?: boolean; text?: string } | null, detail: string): void;
  setCatalog(c: DeviceCatalog): void;
  /** Parc & PRA et Arrivées : masquées tant qu'un administrateur ne les réaffiche pas (point 54) */
  fleetOn(): boolean;
  /** Rôles et accès (28 décembre) : réglage du rôle courant, ou null (tout permis) */
  access(): RoleAccess | null;
  /** Le rôle courant ne voit pas les coûts et contrats (réglage Rôles et accès) */
  hidesCosts(): boolean;
  setRoleAccess(v: RoleAccessSettings, detail: string): void;
  setFleet(on: boolean): void;
}

/** Dernier conflit d'enregistrement par schéma (point 69) */
const conflictAt: Record<string, number> = {};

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
  // Les appels partent dans l'ordre où l'écran les a faits : un lien n'arrive
  // jamais avant l'objet qu'il relie, et une saisie en masse ne sature pas l'API.
  let chain: Promise<any> = Promise.resolve();
  const remote = (fn: () => Promise<any>) => {
    if (DEMO) return Promise.resolve();
    const p = chain.then(fn).catch((e: ApiError) => {
      if (e.status === 401) return;
      get().notify(e.message || "Erreur serveur", "err");
      get().bootstrap();
    });
    chain = p;
    return p;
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
      return (DEMO ? get().db.demoRole || "admin" : get().me?.role || "guest") as any;
    },
    username() {
      return DEMO ? "demo." + (get().db.demoRole || "admin") : get().me?.username || "";
    },
    canWrite(type) {
      const role = get().role();
      if (role === "admin" || role === "superadmin") return true;
      if (type === "admin") return false;
      // Rôles et accès (28 décembre) : modifier et valider se règlent pour tout le rôle
      const acc = get().access();
      if (role === "editor") return type === "validate" ? !acc || acc.validate : !acc || acc.write;
      if (type === "validate") return false;
      if (role === "business") return (!acc || acc.write) && (!type || type === "diagram" || ["process", "actor", "data"].includes(type));
      if (role === "declarant") {
        const sc = get().scopes();
        if (!type) return true;
        if (type === "diagram") return has(sc, "studio", "write");
        return writable(sc).has(type as EntityType);
      }
      return false;
    },
    canEdit(e) {
      if (!e) return false;
      const role = get().role();
      if (role === "admin" || role === "superadmin") return true;
      const acc = get().access();
      if (role === "editor") return !acc || acc.write;
      if (role === "business") return (!acc || acc.write) && ["process", "actor", "data"].includes(e.type);
      // Le déclarant modifie toutes les fiches Solution (relues par la DSI) et les objets de ses périmètres
      if (role === "declarant") return writable(get().scopes()).has(e.type);
      return false;
    },
    scopes() {
      if (get().role() !== "declarant") return {};
      return DEMO ? mergeScopes({ solutions: "write" }, get().db.demoScopes as Scopes) : mergeScopes({ solutions: "write" }, get().me?.scopes as Scopes);
    },
    canRead(type) {
      return get().role() !== "declarant" || readable(get().scopes()).has(type);
    },
    isDsi() {
      return ["superadmin", "admin", "editor"].includes(get().role());
    },
    reviewEntity(id, action, text) {
      commit((d) => {
        const e = d.entities[id];
        if (!e) return;
        if (action === "done") {
          const f = { ...e.f };
          for (const k of REVIEW_KEYS) delete f[k];
          e.f = f;
        } else e.f = { ...e.f, review: "Question", dsiQuestion: text, dsiQuestionBy: d.currentUser, dsiQuestionAt: now(), dsiAnswer: undefined, dsiAnswerAt: undefined };
        audit(d, { action: action === "done" ? "validation" : "modification", target: e.name, targetType: e.type, targetId: id, detail: action === "done" ? "Modification du déclarant relue par la DSI" : `Question de la DSI : ${text}` });
      });
      remote(() => api.post(`/api/entities/${encodeURIComponent(id)}/review`, { action, text }));
    },
    answerQuestion(id, text) {
      commit((d) => {
        const e = d.entities[id];
        if (!e) return;
        e.f = { ...e.f, review: "À revoir", dsiAnswer: text, dsiAnswerAt: now() };
        audit(d, { action: "modification", target: e.name, targetType: e.type, targetId: id, detail: `Réponse à la DSI : ${text}` });
      });
      remote(() => api.post(`/api/entities/${encodeURIComponent(id)}/answer`, { text }));
    },
    async watchMarket(id) {
      if (DEMO) return { ok: false, error: "Démonstration : pas de serveur IA.", prompt: undefined };
      try {
        const e = await api.post(`/api/entities/${encodeURIComponent(id)}/watch`);
        commit((d) => {
          d.entities[id] = e;
        });
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err.message, prompt: err.data?.prompt };
      }
    },
    diagramReload: {},
    setDiagramGraph(id, graph, generation, updatedAt) {
      commit((d) => {
        const dg = d.diagrams.find((x) => x.id === id);
        if (!dg) return;
        dg.graph = graph;
        dg.generation = generation;
        dg.updatedAt = updatedAt || now();
        dg.updatedBy = d.currentUser;
      });
    },
    diagramMe() {
      return DEMO ? get().db.currentUser : get().username();
    },
    myDiagrams() {
      const st = get();
      const out: (Diagram & { access: DiagramAccess })[] = [];
      for (const d of st.db.diagrams) {
        const a = DEMO ? localAccess(st.db, d, st.diagramMe(), undefined, st.role(), st.scopes()) : d.access;
        if (a) out.push({ ...d, access: a });
      }
      return out;
    },
    async setDiagramShares(id, shares) {
      if (!DEMO) {
        try {
          await api.put(`/api/diagrams/${encodeURIComponent(id)}/shares`, { shares });
        } catch (e: any) {
          get().notify(e.message || "Partage refusé", "err");
          return false;
        }
      }
      commit((d) => {
        const dg = d.diagrams.find((x) => x.id === id);
        if (!dg) return;
        dg.shares = shares;
        audit(d, { action: "modification", target: dg.name, targetType: "schéma", targetId: id, detail: shares.length ? `Partages : ${shares.length}` : "Schéma redevenu privé" });
      });
      if (!DEMO) await get().bootstrap();
      return true;
    },
    async transferDiagram(id, to, toName) {
      if (!DEMO) {
        try {
          await api.post(`/api/diagrams/${encodeURIComponent(id)}/transfer`, { to });
        } catch (e: any) {
          get().notify(e.message || "Transfert refusé", "err");
          return false;
        }
        await get().bootstrap();
        return true;
      }
      commit((d) => {
        const dg = d.diagrams.find((x) => x.id === id);
        if (!dg) return;
        const from = dg.ownerName || dg.owner;
        dg.owner = to;
        dg.ownerName = toName || to;
        dg.shares = (dg.shares || []).filter((s) => !(s.kind === "user" && s.principal === to));
        audit(d, { action: "modification", target: dg.name, targetType: "schéma", targetId: id, detail: `Propriété transférée de ${from} à ${toName || to}` });
      });
      return true;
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
          // Démonstration : même règle que le serveur pour un déclarant qui modifie une fiche existante
          const me = get().username();
          if (DEMO && result.type === "application" && get().role() === "declarant" && !(existing.f.validation === "À valider" && existing.f.declaredBy === me) && changed.length)
            result.f = { ...result.f, review: existing.f.review === "Question" ? "Question" : "À revoir", reviewBy: me, reviewByName: db.currentUser, reviewAt: now(), reviewFields: [...new Set([...(existing.f.reviewFields || []), ...changed])] };
          db.entities[existing.id] = result;
          if (!opts?.silent) audit(db, { action: "modification", target: result.name, targetType: result.type, targetId: result.id, detail: changed.length ? `Champs : ${changed.join(", ")}` : undefined });
        } else {
          if (input.type === "application") {
            const declarant = get().role() === "declarant";
            input = { ...input, f: { ...(input.f || {}), validation: declarant ? "À valider" : input.f?.validation || "Validée", ...(declarant ? { declaredBy: get().username(), declaredByName: db.currentUser } : {}) } };
          }
          const prefix = { application: "app", process: "pro", infra: "inf", data: "dat", flow: "flx", actor: "act", site: "site", vendor: "ven", risk: "rsk", device: "dev", profile: "prf", arrival: "arr" }[input.type];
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
      const asked = Date.now();
      commit((d) => {
        const i = d.diagrams.findIndex((x) => x.id === dg.id);
        if (i >= 0) d.diagrams[i] = dg;
        else {
          // Point 59 : un nouveau schéma est privé, à son auteur
          if (!dg.owner) Object.assign(dg, { owner: get().diagramMe(), ownerName: d.currentUser, published: false, shares: [] });
          dg.kind = dg.kind || "applicatif";
          dg.access = "owner";
          d.diagrams.unshift(dg);
          audit(d, { action: "création", target: dg.name, targetType: "schéma", targetId: dg.id, detail: "Privé" });
        }
      });
      if (dg.pendingSkeleton && !dg.elements.length) return; // converti à l'ouverture du Studio
      const url = `/api/diagrams/${encodeURIComponent(dg.id)}`;
      const current = () => get().db.diagrams.find((x) => x.id === dg.id);
      const setGen = (g: number) => set((s) => ({ db: { ...s.db, diagrams: s.db.diagrams.map((x) => (x.id === dg.id ? { ...x, generation: g } : x)) } }));
      const body = () => ({ name: dg.name, description: dg.description, elements: dg.elements, files: dg.files || {}, kind: dg.kind, infraView: dg.infraView, generation: current()?.generation ?? 0, ...(!prev ? { site: dg.site, graph: dg.graph } : {}) });
      remote(async () => {
        // Un conflit a eu lieu après cette demande : elle porte sur l'ancienne version, on ne l'envoie pas
        if ((conflictAt[dg.id] || 0) > asked) return;
        try {
          const prevRevs = prev?.revisions || [];
          const added = dg.revisions.filter((r) => !prevRevs.some((p) => p.n === r.n));
          if (!added.length) {
            const r = await api.put(url, body());
            if (typeof r?.generation === "number") setGen(r.generation);
          }
          // Nouvelle version : le serveur numérote, horodate et scelle (SHA-256)
          for (const r of added) {
            const w = await api.put(url, body());
            if (typeof w?.generation === "number") setGen(w.generation);
            await api.post(`${url}/revisions`, { comment: r.comment, status: r.status, elements: r.elements });
          }
          // Changements de statut
          for (const r of dg.revisions) {
            const p = prevRevs.find((x) => x.n === r.n);
            if (p && p.status !== r.status) await api.patch(`${url}/revisions/${r.n}`, { status: r.status });
          }
          if (added.length) await get().bootstrap();
        } catch (e: any) {
          if (e?.code !== "DIAGRAM_CONFLICT") throw e;
          // Point 69 : rien n'est écrasé. Notre version part dans un schéma à part, la sienne s'affiche.
          conflictAt[dg.id] = Date.now();
          const copyId = uid("dgm");
          const stamp = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
          const copyName = `${dg.name} (ma version du ${stamp})`;
          await api.put(`/api/diagrams/${encodeURIComponent(copyId)}`, { name: copyName, description: dg.description, elements: dg.elements, files: dg.files || {}, kind: dg.kind, infraView: dg.infraView });
          await get().bootstrap();
          set((s) => ({ diagramReload: { ...s.diagramReload, [dg.id]: (s.diagramReload[dg.id] || 0) + 1 } }));
          get().notify(`${e.data?.updatedBy || "Une autre personne"} a enregistré ce schéma pendant que vous le modifiiez : ses changements sont affichés. Les vôtres sont gardés dans « ${copyName} », dans Mes schémas.`, "warn");
        }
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
    createMany(inputs, label) {
      const out: Entity[] = [];
      commit((db) => {
        for (const input of inputs) {
          const prefix = { device: "dev", infra: "inf", arrival: "arr", profile: "prf", site: "site" }[input.type as string] || "obj";
          const e = { id: uid(prefix), source: "manuel", ...input, f: input.f || {}, createdAt: now(), updatedAt: now() } as Entity;
          db.entities[e.id] = e;
          out.push(e);
        }
        audit(db, { action: "création", target: label, detail: `${out.length} fiche(s)` });
      });
      for (const e of out) remote(() => api.put(`/api/entities/${encodeURIComponent(e.id)}`, entityBody(e)));
      return out;
    },
    setCollect(v) {
      const value = { deadline: v.deadline || null, reviewSince: v.reviewSince || null, target: v.target || null };
      commit((d) => {
        d.settings = { ...(d.settings || {}), collect: value };
        audit(d, { action: "modification", target: "Collecte", detail: `Objectif : ${value.target || "aucun"} · échéance : ${value.deadline || "aucune"} · revue depuis : ${value.reviewSince || "aucune"}` });
      });
      remote(() => api.put("/api/settings/collect", { value: { deadline: value.deadline || "", reviewSince: value.reviewSince || "", target: value.target || "" } }));
    },
    setMessage(id, v, detail) {
      const cur = { ...(get().db.settings?.messages || {}) };
      if (v === null) delete cur[id];
      else cur[id] = { ...(v.off !== undefined ? { off: v.off } : {}), ...(v.text !== undefined && v.text !== "" ? { text: v.text } : {}) };
      commit((d) => {
        d.settings = { ...(d.settings || {}), messages: cur };
        audit(d, { action: "modification", target: "Messages aux déclarants", detail });
      });
      remote(() => api.put("/api/settings/messages", { value: cur, detail }));
    },
    fleetOn() {
      return get().db.settings?.modules?.fleet === true;
    },
    access() {
      return accessOf(get().db.settings, get().role());
    },
    hidesCosts() {
      const a = get().access();
      return !!a && !a.costs;
    },
    setRoleAccess(v, detail) {
      commit((d) => {
        d.settings = { ...(d.settings || {}), roleAccess: v };
        audit(d, { action: "modification", target: "Rôles et accès", detail });
      });
      remote(() => api.put("/api/settings/roleAccess", { value: v }));
    },
    setFleet(on) {
      commit((d) => {
        d.settings = { ...(d.settings || {}), modules: { fleet: on } };
        audit(d, { action: "modification", target: "Pages affichées", detail: `Parc & PRA et Arrivées : ${on ? "affichées" : "masquées"}` });
      });
      remote(() => api.put("/api/settings/modules", { value: { fleet: on } }));
    },
    setCatalog(c) {
      commit((d) => {
        d.settings = { ...(d.settings || {}), deviceCatalog: c };
        audit(d, { action: "modification", target: "Types de matériel", detail: `${c.types.length} type(s), ${c.families.length} famille(s)` });
      });
      remote(() => api.put("/api/settings/deviceCatalog", { value: c }));
    },
    setCustomFields(type, fields) {
      commit((d) => {
        d.customFields[type] = fields;
        audit(d, { action: "modification", target: `Modèle « ${TYPES[type].label} »`, detail: `${fields.length} champ(s) personnalisé(s)` });
      });
      remote(() => api.put(`/api/custom-fields/${type}`, { fields }));
    },
    setUser(name) {
      commit((d) => {
        d.currentUser = name;
        d.demoRole = DEMO_ROLES[name] || "declarant";
        d.demoScopes = DEMO_SCOPES[name] || {};
      });
    },
    reset(kind = "starter") {
      const db = migrateDB(kind === "example" ? buildSeed() : buildStarter());
      set({ db });
      persistLocal(db);
    },
    importDB(db) {
      db = db.version !== 5 ? migrateDB(db) : migrateSchemas(db);
      set({ db });
      persistLocal(db);
    },
  };
});

// Registre du catalogue de matériel, lu par les formulaires et les listes
setCurrentCatalog(catalogOf(useStore.getState().db));
useStore.subscribe((s, prev) => {
  if (s.db.settings !== prev.db.settings) setCurrentCatalog(catalogOf(s.db));
});

// Mêmes périmètres que les comptes de démonstration du serveur
const PRESETS_DEMO: Record<string, Scopes> = {
  infra: { solutions: "write", usages: "read", cartographie: "read", studio: "read", infra: "write", parc: "write" },
  dev: { solutions: "write", usages: "read", cartographie: "read", studio: "write", flux: "write", infra: "read" },
};
const DEMO_ROLES: Record<string, NonNullable<DB["demoRole"]>> = { "Rémi (Méthodes & Process)": "admin", "Raphaël (DSI)": "editor", "Lionel (déclarant infra)": "declarant", "Équipe dev (déclarant)": "declarant", "Contributeur Qualité": "business", "Référent GazElec (déclarant)": "declarant" };
const DEMO_SCOPES: Record<string, Scopes> = { "Lionel (déclarant infra)": PRESETS_DEMO.infra, "Équipe dev (déclarant)": PRESETS_DEMO.dev };
/** Démonstration : les personnes à qui partager un schéma */
export const demoPeople = () =>
  Object.entries(DEMO_ROLES).map(([name, role]) => ({ username: name, name, role, scopes: DEMO_SCOPES[name] || {} }));
const REVIEW_KEYS = ["review", "reviewBy", "reviewByName", "reviewAt", "reviewFields", "dsiQuestion", "dsiQuestionBy", "dsiQuestionAt", "dsiAnswer", "dsiAnswerAt"];

export const byType = (db: DB, t: EntityType) => Object.values(db.entities).filter((e) => e.type === t).sort((a, b) => a.name.localeCompare(b.name, "fr"));
export const ent = (db: DB, id?: string) => (id ? db.entities[id] : undefined);
