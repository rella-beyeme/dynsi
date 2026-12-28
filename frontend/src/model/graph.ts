import { Graph, layout } from "@dagrejs/dagre";
import type { DB, Entity, EntityType, MapMode } from "./types";
import { RELATIONS, TYPES } from "./schema";
import { infraEdges } from "./infraPlan";

// =====================================================================
// Moteur de graphe : construit les vues cartographiques à partir du
// référentiel (jamais l'inverse), calcule l'impact et la mise en page.
// =====================================================================

export interface GEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind: string; // relation kind | "flow" | "parent" | "risk"
  flowId?: string;
  dashed?: boolean;
  highlight?: boolean;
}

export interface GNode {
  id: string;
  e: Entity;
  x: number;
  y: number;
  w: number;
  h: number;
  lane?: string;
  dim?: boolean;
  level?: number; // distance (impact)
  /** Liens : élément en amont de l'outil choisi */
  up?: boolean;
}

export interface GView {
  nodes: GNode[];
  edges: GEdge[];
  lanes?: { label: string; y: number; h: number; color: string }[];
}

export const NODE_W = 210;
/** Police Excalidraw « Nunito » (lisible, non manuscrite) */
export const FONT = 6;
export const NODE_H = 58;

/** Toutes les arêtes « affichables » du référentiel. */
export function allEdges(db: DB): GEdge[] {
  const out: GEdge[] = [];
  for (const r of db.relations) {
    out.push({ id: r.id, from: r.from, to: r.to, kind: r.kind, label: r.role || RELATIONS[r.kind].label, dashed: r.kind === "responsible" || r.kind === "provided_by" });
  }
  for (const e of Object.values(db.entities)) {
    if (e.type === "flow" && e.f.source && e.f.target) {
      out.push({ id: `e-${e.id}`, from: e.f.source, to: e.f.target, kind: "flow", flowId: e.id, label: `${e.f.protocol || ""}${e.f.port ? ":" + e.f.port : ""}` });
      if (e.f.via) {
        out.push({ id: `v1-${e.id}`, from: e.f.source, to: e.f.via, kind: "via", flowId: e.id, dashed: true });
        out.push({ id: `v2-${e.id}`, from: e.f.via, to: e.f.target, kind: "via", flowId: e.id, dashed: true });
      }
    }
    if ((e.type === "process" || e.type === "actor") && e.f.parent && db.entities[e.f.parent]) {
      out.push({ id: `p-${e.id}`, from: e.id, to: e.f.parent, kind: "parent", label: "fait partie de", dashed: true });
    }
    if (e.type === "application") {
      if (e.f.parentSolution && db.entities[e.f.parentSolution]) out.push({ id: `sp-${e.id}`, from: e.id, to: e.f.parentSolution, kind: "parent", label: "module de", dashed: true });
      if (e.f.ownerService && db.entities[e.f.ownerService]) out.push({ id: `ow-${e.id}`, from: e.f.ownerService, to: e.id, kind: "owner", label: "propriétaire", dashed: true });
      for (const u of e.f.userServices || []) if (u !== e.f.ownerService && db.entities[u]) out.push({ id: `us-${e.id}-${u}`, from: u, to: e.id, kind: "user", label: "utilise", dashed: true });
      // « Serveurs ou VM qui l'hébergent », saisis dans la fiche (sans doublon avec un lien existant)
      for (const h of e.f.hostedOn || [])
        if (db.entities[h] && !db.relations.some((r) => r.kind === "hosted_on" && r.from === e.id && r.to === h)) out.push({ id: `ho-${e.id}-${h}`, from: e.id, to: h, kind: "hosted_on", label: "hébergée sur" });
    }
    // Base de données : solutions qui l'utilisent, saisies dans la fiche de la base
    if (e.type === "data")
      for (const a of e.f.usedBy || [])
        if (db.entities[a] && !db.relations.some((r) => r.kind === "uses_data" && r.from === a && r.to === e.id)) out.push({ id: `ub-${e.id}-${a}`, from: a, to: e.id, kind: "uses_data", label: "utilise la base" });
    if (e.type === "risk") for (const t of e.f.targets || []) if (db.entities[t]) out.push({ id: `r-${e.id}-${t}`, from: e.id, to: t, kind: "risk", label: "menace", dashed: true });
  }
  return out;
}

// ---------------------------------------------------------------------
// Analyse d'impact
// « A a besoin de B » : si B tombe ou évolue, A est impacté.
// ---------------------------------------------------------------------
export function needsEdges(db: DB): [string, string, string][] {
  const out: [string, string, string][] = []; // [dependant, dependency, motif]
  for (const r of db.relations) {
    if (r.kind === "hosted_on") out.push([r.from, r.to, "hébergé sur"]);
    if (r.kind === "depends_on") out.push([r.from, r.to, "dépend de"]);
    if (r.kind === "supports") out.push([r.to, r.from, "s'appuie sur"]);
    if (r.kind === "located_at") out.push([r.from, r.to, "situé à"]);
    if (r.kind === "provided_by") out.push([r.from, r.to, "fourni par"]);
  }
  for (const e of Object.values(db.entities)) {
    if (e.type === "flow" && e.f.source && e.f.target && e.f.status !== "Décommissionné") {
      out.push([e.f.target, e.f.source, `reçoit « ${e.name} »`]);
      if (e.f.via) {
        out.push([e.f.target, e.f.via, `flux via ${db.entities[e.f.via]?.name}`]);
      }
    }
    if (e.type === "process" && e.f.parent) out.push([e.f.parent, e.id, "inclut l'activité"]);
    if (e.type === "application" && e.f.parentSolution) out.push([e.id, e.f.parentSolution, "module de"]);
    if (e.type === "application") for (const h of e.f.hostedOn || []) if (db.entities[h]) out.push([e.id, h, "hébergée sur"]);
    if (e.type === "data") for (const a of e.f.usedBy || []) if (db.entities[a]) out.push([a, e.id, "utilise la base"]);
  }
  // Point 67 : les liaisons des schémas d'infrastructure
  out.push(...infraEdges(db));
  return out;
}

export interface ImpactResult {
  impacted: Map<string, { level: number; via?: string; reason?: string }>;
  actors: { actor: Entity; role: string; on: Entity }[];
}

export function computeImpact(db: DB, focusId: string, maxDepth = 6): ImpactResult {
  const rev = new Map<string, [string, string][]>(); // dependency → [dependant, motif]
  for (const [a, b, m] of needsEdges(db)) {
    if (!rev.has(b)) rev.set(b, []);
    rev.get(b)!.push([a, m]);
  }
  const impacted = new Map<string, { level: number; via?: string; reason?: string }>();
  impacted.set(focusId, { level: 0 });
  let frontier = [focusId];
  for (let lvl = 1; lvl <= maxDepth && frontier.length; lvl++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const [dep, motif] of rev.get(id) || []) {
        if (!impacted.has(dep) && db.entities[dep]) {
          impacted.set(dep, { level: lvl, via: id, reason: motif });
          next.push(dep);
        }
      }
    }
    frontier = next;
  }
  const actors: ImpactResult["actors"] = [];
  for (const r of db.relations) {
    if (r.kind === "responsible" && impacted.has(r.to)) {
      const t = db.entities[r.to];
      const a = db.entities[r.from];
      if (a && t && (t.type === "application" || t.type === "process")) actors.push({ actor: a, role: r.role || "", on: t });
    }
  }
  for (const id of impacted.keys()) {
    const t = db.entities[id];
    if (t?.type !== "application") continue;
    if (t.f.ownerService && db.entities[t.f.ownerService]) actors.push({ actor: db.entities[t.f.ownerService], role: "Service propriétaire", on: t });
    for (const u of t.f.userServices || []) if (u !== t.f.ownerService && db.entities[u]) actors.push({ actor: db.entities[u], role: "Service utilisateur", on: t });
  }
  return { impacted, actors };
}

// ---------------------------------------------------------------------
// « De quoi dépend-il ? » : le chemin inverse de l'impact.
// Direct = ce dont l'élément a besoin lui-même ; indirect = ce dont ces
// éléments ont besoin à leur tour (ex. la Comptabilité utilise Anael,
// alimenté par Gescom : elle dépend indirectement de Gescom).
// Pour une direction ou une équipe, le point de départ est l'ensemble des
// solutions qu'elle possède ou utilise.
// ---------------------------------------------------------------------
export function computeUpstream(db: DB, focusId: string, maxDepth = 6): ImpactResult["impacted"] {
  const fwd = new Map<string, [string, string][]>(); // dépendant → [dépendance, motif]
  for (const [a, b, m] of needsEdges(db)) {
    if (!fwd.has(a)) fwd.set(a, []);
    fwd.get(a)!.push([b, m]);
  }
  const out = new Map<string, { level: number; via?: string; reason?: string }>();
  out.set(focusId, { level: 0 });
  let frontier = [focusId];
  const focus = db.entities[focusId];
  if (focus?.type === "actor") {
    const inside = (actorId?: string) => {
      let a = actorId ? db.entities[actorId] : undefined;
      for (let g = 0; a && g < 8; g++) {
        if (a.id === focusId) return true;
        a = a.f.parent ? db.entities[a.f.parent] : undefined;
      }
      return false;
    };
    frontier = [];
    for (const s of Object.values(db.entities)) {
      if (s.type !== "application" || s.f.status === "Décommissionnée") continue;
      const owner = inside(s.f.ownerService);
      if (owner || (s.f.userServices || []).some(inside)) {
        out.set(s.id, { level: 1, via: focusId, reason: owner ? "propriétaire" : "utilise" });
        frontier.push(s.id);
      }
    }
  }
  for (let lvl = out.size > 1 ? 2 : 1; lvl <= maxDepth && frontier.length; lvl++) {
    const next: string[] = [];
    for (const id of frontier)
      for (const [dep, motif] of fwd.get(id) || [])
        if (!out.has(dep) && db.entities[dep]) {
          out.set(dep, { level: lvl, via: id, reason: motif });
          next.push(dep);
        }
    frontier = next;
  }
  return out;
}

// ---------------------------------------------------------------------
// Construction des vues
// ---------------------------------------------------------------------
export interface ViewParams {
  mode: MapMode;
  focusId?: string;
  depth?: number;
  layers: EntityType[];
  dataId?: string;
  onlyData?: boolean;
  /** Écosystème : n'afficher que les liens rayonnant depuis l'objet central */
  starOnly?: boolean;
  /** Liens d'un outil : ce dont il a besoin (amont), ce qu'il alimente (aval) ou les deux (retour de Guilhem, 23 décembre) */
  sens?: "up" | "down" | "both";
}

export function buildView(db: DB, p: ViewParams): GView {
  const edges = allEdges(db);
  const layerSet = new Set(p.layers);
  if (p.mode === "urbanisation") return urbanisation(db, p, edges);

  let ids = new Set<string>();
  let shown: GEdge[] = [];
  const levels = new Map<string, number>();

  if (p.mode === "ecosysteme") {
    const focus = p.focusId && db.entities[p.focusId] ? p.focusId : undefined;
    if (!focus) {
      for (const e of Object.values(db.entities)) if (layerSet.has(e.type) && e.type !== "flow" && e.type !== "risk") ids.add(e.id);
    } else {
      const adj = new Map<string, string[]>();
      for (const ed of edges) {
        if (ed.kind === "via") continue;
        (adj.get(ed.from) || adj.set(ed.from, []).get(ed.from)!).push(ed.to);
        (adj.get(ed.to) || adj.set(ed.to, []).get(ed.to)!).push(ed.from);
      }
      ids.add(focus);
      levels.set(focus, 0);
      let frontier = [focus];
      for (let d = 1; d <= (p.depth || 1); d++) {
        const next: string[] = [];
        for (const id of frontier)
          for (const n of adj.get(id) || []) {
            const e = db.entities[n];
            if (!e || ids.has(n) || !layerSet.has(e.type)) continue;
            ids.add(n);
            levels.set(n, d);
            next.push(n);
          }
        frontier = next;
      }
    }
    shown = edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.kind !== "via");
    // Lecture simple : seulement les liens qui partent de l'objet central (pas les liens entre voisins)
    if (focus && p.starOnly) shown = shown.filter((e) => e.from === focus || e.to === focus || (levels.get(e.from) ?? 9) !== (levels.get(e.to) ?? 9) && Math.min(levels.get(e.from) ?? 9, levels.get(e.to) ?? 9) > 0 && Math.abs((levels.get(e.from) ?? 9) - (levels.get(e.to) ?? 9)) === 1);
  }

  if (p.mode === "flux") {
    const flows = Object.values(db.entities).filter((e) => e.type === "flow" && e.f.source && e.f.target);
    const hit = (f: Entity) => !p.dataId || (f.f.data || []).includes(p.dataId);
    for (const f of flows) {
      if (p.onlyData && p.dataId && !hit(f)) continue;
      ids.add(f.f.source);
      ids.add(f.f.target);
      if (f.f.via) ids.add(f.f.via);
    }
    if (p.dataId) {
      for (const r of db.relations) if (r.kind === "uses_data" && r.to === p.dataId) ids.add(r.from);
    }
    shown = edges
      .filter((e) => (e.kind === "flow" || e.kind === "via") && ids.has(e.from) && ids.has(e.to))
      .map((e) => {
        const f = e.flowId ? db.entities[e.flowId] : undefined;
        const h = p.dataId ? !!f && hit(f) : false;
        return { ...e, label: e.kind === "flow" ? `${f?.name}${f?.f.protocol ? " · " + f.f.protocol : ""}` : undefined, highlight: h };
      });
    if (p.onlyData && p.dataId) shown = shown.filter((e) => {
      const f = e.flowId ? db.entities[e.flowId] : undefined;
      return !!f && hit(f);
    });
    if (p.dataId) {
      const touched = new Set<string>();
      for (const e of shown) if (e.highlight) (touched.add(e.from), touched.add(e.to));
      for (const r of db.relations) if (r.kind === "uses_data" && r.to === p.dataId) touched.add(r.from);
      for (const id of ids) if (!touched.has(id)) levels.set(id, -1);
    }
  }

  if (p.mode === "dependances" && p.focusId && db.entities[p.focusId]) {
    const up = computeUpstream(db, p.focusId, p.depth || 6);
    for (const [id, v] of up) {
      const e = db.entities[id];
      if (!layerSet.has(e.type) && id !== p.focusId) continue;
      ids.add(id);
      levels.set(id, v.level);
    }
    for (const [id, v] of up)
      if (v.via && ids.has(id) && ids.has(v.via))
        shown.push({ id: `dep-${id}`, from: v.via, to: id, kind: (v.level <= 1 || db.entities[v.via]?.type === "actor") ? "dep-direct" : "dep-indirect", label: v.reason, highlight: v.level <= 1, dashed: v.level > 1 && db.entities[v.via]?.type !== "actor" });
  }

  if (p.mode === "impact" && p.focusId && db.entities[p.focusId]) {
    const res = computeImpact(db, p.focusId, p.depth || 6);
    for (const [id, v] of res.impacted) {
      const e = db.entities[id];
      if (!layerSet.has(e.type) && id !== p.focusId) continue;
      ids.add(id);
      levels.set(id, v.level);
    }
    if (layerSet.has("actor"))
      for (const a of res.actors) {
        ids.add(a.actor.id);
        levels.set(a.actor.id, 99);
      }
    for (const [id, v] of res.impacted) {
      if (v.via && ids.has(id) && ids.has(v.via)) shown.push({ id: `imp-${id}`, from: v.via, to: id, kind: v.level <= 1 ? "impact" : "impact-indirect", label: v.reason, highlight: v.level <= 1, dashed: v.level > 1 });
    }
    for (const a of res.actors) if (ids.has(a.actor.id) && ids.has(a.on.id)) shown.push({ id: `ia-${a.actor.id}-${a.on.id}`, from: a.on.id, to: a.actor.id, kind: "notify", label: a.role, dashed: true });
  }

  const upIds = new Set<string>();
  if (p.mode === "liens" && p.focusId && db.entities[p.focusId]) {
    const sens = p.sens || "both";
    ids.add(p.focusId);
    levels.set(p.focusId, 0);
    if (sens !== "down") {
      // En amont : la flèche va de la dépendance vers l'outil qui en a besoin, pour lire de gauche à droite
      const up = computeUpstream(db, p.focusId, p.depth || 6);
      for (const [id, v] of up) {
        if (id === p.focusId || db.entities[id].type === "actor" || !layerSet.has(db.entities[id].type)) continue;
        ids.add(id);
        upIds.add(id);
        levels.set(id, v.level);
      }
      for (const [id, v] of up) if (v.via && upIds.has(id) && ids.has(v.via)) shown.push({ id: `lup-${id}`, from: id, to: v.via, kind: v.level <= 1 ? "dep-direct" : "dep-indirect", label: v.reason, highlight: v.level <= 1, dashed: v.level > 1 });
    }
    if (sens !== "up") {
      const res = computeImpact(db, p.focusId, p.depth || 6);
      for (const [id, v] of res.impacted) {
        if (id === p.focusId || upIds.has(id) || !layerSet.has(db.entities[id].type)) continue;
        ids.add(id);
        levels.set(id, v.level);
      }
      for (const [id, v] of res.impacted) if (v.via && ids.has(id) && ids.has(v.via) && !upIds.has(id)) shown.push({ id: `ldown-${id}`, from: v.via, to: id, kind: v.level <= 1 ? "impact" : "impact-indirect", label: v.reason, highlight: v.level <= 1, dashed: v.level > 1 });
    }
  }

  const nodes = [...ids].map((id) => ({ id, e: db.entities[id], x: 0, y: 0, w: NODE_W, h: NODE_H, level: levels.get(id), dim: levels.get(id) === -1, up: upIds.has(id) }));
  return autoLayout({ nodes, edges: dedupe(shown) }, p.mode === "impact" ? "LR" : "LR");
}

function dedupe(edges: GEdge[]) {
  const seen = new Set<string>();
  return edges.filter((e) => {
    const k = e.id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function autoLayout(v: GView, rankdir: "LR" | "TB" = "LR"): GView {
  const g = new Graph({ multigraph: true });
  g.setGraph({ rankdir, nodesep: 26, ranksep: 110, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of v.nodes) g.setNode(n.id, { width: n.w, height: n.h });
  for (const e of v.edges) if (g.hasNode(e.from) && g.hasNode(e.to)) g.setEdge(e.from, e.to, {}, e.id);
  layout(g);
  for (const n of v.nodes) {
    const p = g.node(n.id) as any;
    n.x = p.x - n.w / 2;
    n.y = p.y - n.h / 2;
  }
  return v;
}

// ---------------------------------------------------------------------
// Vue d'urbanisation : 4 couches (Processus / Activités / Applications / Infra)
// ---------------------------------------------------------------------
function urbanisation(db: DB, p: ViewParams, edges: GEdge[]): GView {
  const all = Object.values(db.entities);
  let procs = all.filter((e) => e.type === "process" && e.f.level === "Processus");
  if (p.focusId && db.entities[p.focusId]?.type === "process") {
    const root = db.entities[p.focusId].f.level === "Processus" ? p.focusId : db.entities[p.focusId].f.parent;
    procs = procs.filter((x) => x.id === root);
  }
  const procIds = new Set(procs.map((x) => x.id));
  const acts = all.filter((e) => e.type === "process" && e.f.level !== "Processus" && procIds.has(e.f.parent));
  const actIds = new Set(acts.map((x) => x.id));
  const appIds = new Set(db.relations.filter((r) => r.kind === "supports" && (actIds.has(r.to) || procIds.has(r.to))).map((r) => r.from));
  const apps = [...appIds].map((id) => db.entities[id]).filter(Boolean);
  const infIds = new Set(db.relations.filter((r) => r.kind === "hosted_on" && appIds.has(r.from) && db.entities[r.to]?.type === "infra").map((r) => r.to));
  const infra = p.layers.includes("infra") ? [...infIds].map((id) => db.entities[id]).filter(Boolean) : [];

  const lanes: { key: string; label: string; items: Entity[]; color: string }[] = [
    { key: "proc", label: "Processus", items: procs, color: TYPES.process.color },
    { key: "act", label: "Activités", items: acts, color: TYPES.process.color },
    { key: "app", label: "Solutions", items: apps, color: TYPES.application.color },
    { key: "inf", label: "Infrastructure", items: infra, color: TYPES.infra.color },
  ];
  // Ordonnancement : activités groupées par processus, puis barycentre
  const order = new Map<string, number>();
  procs.forEach((x, i) => order.set(x.id, i * 10));
  // Rang dans le déroulé (« Étape suivante ») : une étape sans prédécesseur commence la chaîne
  const rank = new Map<string, number>();
  const preds = new Set(acts.map((x) => x.f.next).filter(Boolean));
  for (const start of acts.filter((x) => !preds.has(x.id))) {
    let cur: Entity | undefined = start, n = 0;
    while (cur && !rank.has(cur.id) && n < 200) {
      rank.set(cur.id, n++);
      cur = cur.f.next ? db.entities[cur.f.next] : undefined;
    }
  }
  acts.sort((a, b) => (order.get(a.f.parent)! - order.get(b.f.parent)!) || (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999) || a.name.localeCompare(b.name));
  acts.forEach((x, i) => order.set(x.id, i));
  const bary = (id: string, linked: (id: string) => string[]) => {
    const ls = linked(id).filter((l) => order.has(l));
    return ls.length ? ls.reduce((s, l) => s + order.get(l)!, 0) / ls.length : 9999;
  };
  const appLinks = (id: string) => db.relations.filter((r) => r.kind === "supports" && r.from === id).map((r) => r.to);
  apps.sort((a, b) => bary(a.id, appLinks) - bary(b.id, appLinks));
  apps.forEach((x, i) => order.set(x.id, i));
  const infLinks = (id: string) => db.relations.filter((r) => r.kind === "hosted_on" && r.to === id).map((r) => r.from);
  infra.sort((a, b) => bary(a.id, infLinks) - bary(b.id, infLinks));

  const GAP = 24, LANE_H = 140, LEFT = 150;
  const width = Math.max(...lanes.map((l) => l.items.length)) * (NODE_W + GAP);
  const nodes: GNode[] = [];
  const outLanes: GView["lanes"] = [];
  lanes.forEach((lane, li) => {
    const y = li * LANE_H;
    outLanes.push({ label: lane.label, y, h: LANE_H, color: lane.color });
    const rowW = lane.items.length * (NODE_W + GAP);
    const off = LEFT + (width - rowW) / 2;
    lane.items.forEach((e, i) => nodes.push({ id: e.id, e, x: off + i * (NODE_W + GAP), y: y + (LANE_H - NODE_H) / 2, w: NODE_W, h: NODE_H, lane: lane.key }));
  });
  const ids = new Set(nodes.map((n) => n.id));
  const shown = edges.filter((e) => ids.has(e.from) && ids.has(e.to) && (e.kind === "supports" || e.kind === "hosted_on" || e.kind === "parent"));
  for (const a of acts) if (a.f.next && ids.has(a.f.next)) shown.push({ id: `nx-${a.id}`, from: a.id, to: a.f.next, kind: "next", label: "puis", highlight: true });
  return { nodes, edges: shown, lanes: outLanes };
}

// ---------------------------------------------------------------------
// Conversion d'une vue en éléments Excalidraw (Studio).
// Chaque forme porte customData.refId → le dessin reste lié au référentiel.
// ---------------------------------------------------------------------
export function viewToSkeleton(v: GView, ox = 0, oy = 0): any[] {
  const sk: any[] = [];
  if (v.lanes) {
    const maxX = Math.max(...v.nodes.map((n) => n.x + n.w)) + 40;
    for (const l of v.lanes) {
      sk.push({ type: "rectangle", x: ox, y: oy + l.y + 6, width: maxX, height: l.h - 12, strokeColor: l.color, backgroundColor: "transparent", strokeStyle: "dashed", roughness: 0, roundness: { type: 3 }, opacity: 60 });
      sk.push({ type: "text", x: ox + 16, y: oy + l.y + l.h / 2 - 12, text: l.label.toUpperCase(), fontSize: 12, fontFamily: FONT, strokeColor: l.color });
    }
  }
  const rect = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const n of v.nodes) {
    sk.push(nodeSkeleton(n.e, ox + n.x, oy + n.y, n.w, n.h));
    rect.set(n.id, { x: ox + n.x, y: oy + n.y, w: n.w, h: n.h });
  }
  for (const e of v.edges) {
    const a = rect.get(e.from), b = rect.get(e.to);
    if (!a || !b) continue;
    const [sx, sy, ex, ey] = anchor(a, b);
    sk.push({
      type: "arrow",
      x: sx,
      y: sy,
      width: Math.abs(ex - sx),
      height: Math.abs(ey - sy),
      points: [[0, 0], [ex - sx, ey - sy]],
      start: { id: `ref-${e.from}` },
      end: { id: `ref-${e.to}` },
      strokeColor: e.highlight ? "#EF3125" : e.kind === "flow" ? "#0e7490" : "#64748b",
      strokeStyle: e.dashed ? "dashed" : "solid",
      roughness: 0,
      endArrowhead: "arrow",
      label: e.label && e.kind === "flow" ? { text: e.label, fontSize: 11, fontFamily: FONT } : undefined,
      customData: e.flowId ? { refId: e.flowId, refType: "flow" } : { relKind: e.kind },
    });
  }
  return sk;
}

/** Points d'ancrage : bord le plus proche entre deux rectangles. */
export function anchor(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  const ac = [a.x + a.w / 2, a.y + a.h / 2], bc = [b.x + b.w / 2, b.y + b.h / 2];
  const dx = bc[0] - ac[0], dy = bc[1] - ac[1];
  const G = 6;
  if (Math.abs(dy) > Math.abs(dx) * 0.6) {
    return dy > 0 ? [ac[0], a.y + a.h + G, bc[0], b.y - G] : [ac[0], a.y - G, bc[0], b.y + b.h + G];
  }
  return dx > 0 ? [a.x + a.w + G, ac[1], b.x - G, bc[1]] : [a.x - G, ac[1], b.x + b.w + G, bc[1]];
}

/** Coupe un libellé en lignes courtes pour tenir dans la forme. */
export function sub(e: Entity) {
  return e.type === "process" ? e.f.level || "Processus" : e.type === "infra" ? e.f.kind || TYPES.infra.label : TYPES[e.type].label;
}

export function wrapLabel(t: string, max = 24) {
  const out: string[] = [];
  let line = "";
  for (const w of t.split(/\s+/)) {
    if ((line + " " + w).trim().length > max && line) (out.push(line), (line = w));
    else line = (line + " " + w).trim();
  }
  if (line) out.push(line);
  return out.slice(0, 3).join("\n");
}

export function nodeSkeleton(e: Entity, x: number, y: number, w = NODE_W, h = NODE_H) {
  const m = TYPES[e.type];
  const shape = e.type === "data" ? "ellipse" : e.type === "process" ? "rectangle" : e.type === "actor" ? "ellipse" : e.type === "infra" ? "rectangle" : "rectangle";
  return {
    type: shape,
    id: `ref-${e.id}`,
    x,
    y,
    width: w,
    height: h,
    strokeColor: m.color,
    backgroundColor: m.bg,
    fillStyle: "solid",
    strokeWidth: e.type === "application" ? 2 : 1,
    roughness: 0,
    roundness: e.type === "infra" ? null : { type: 3 },
    label: { text: `${wrapLabel(e.name)}\n${sub(e)}`, fontSize: 13, fontFamily: FONT, strokeColor: "#0f172a" },
    customData: { refId: e.id, refType: e.type },
  };
}
