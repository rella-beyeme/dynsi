import type { DB, Diagram, Entity, InfraGraph } from "./types";

// =====================================================================
// Schémas d'infrastructure (lot 4, points 66, 67 et 71) : le plan d'un
// site au format de l'éditeur d'Atlas, dont les équipements sont des
// fiches DynMapSI.
// =====================================================================

export const emptyGraph = (): InfraGraph => ({ nodes: [], links: [], nets: [] });

/** Types d'Atlas qui ne sont pas des équipements (pas de fiche) */
const LOGICAL = ["bloc", "siteLink", "internet", "bvpn"];
/** Équipements réseau : les autres équipements en dépendent (analyse d'impact) */
const NETWORK = ["switch", "stack", "routeur", "operateur", "passerelle", "parefeu", "wifi"];

/** Type DynMapSI d'une fiche → type d'équipement d'Atlas */
export function atlasKind(e: Entity): string {
  const k = String(e.f.kind || "");
  if (k === "Pare-feu") return "parefeu";
  if (k === "Équipement réseau") return /rout/i.test(e.name) ? "routeur" : /wi-?fi|borne/i.test(e.name) ? "wifi" : "switch";
  if (["Serveur physique", "Serveur IA (GPU)", "Machine virtuelle", "Cluster / hyperviseur", "Base de données", "Middleware / ETL", "Stockage / sauvegarde", "Annuaire"].includes(k)) return "serveur";
  return "autre";
}
/** Type d'équipement d'Atlas → type de la fiche DynMapSI créée */
export function dynKind(kind: string): string {
  if (kind === "parefeu") return "Pare-feu";
  if (kind === "serveur") return "Serveur physique";
  if (["switch", "stack", "routeur", "operateur", "passerelle", "wifi", "pabx"].includes(kind)) return "Équipement réseau";
  return "Terminal / IoT";
}

/** Site d'une fiche d'infrastructure : son champ Site, sinon la relation « situé à » */
export function siteOf(db: DB, e: Entity): string | undefined {
  if (e.f.site && db.entities[e.f.site]?.type === "site") return e.f.site;
  return db.relations.find((r) => r.kind === "located_at" && r.from === e.id)?.to;
}

/** Le répertoire attendu par l'éditeur d'Atlas, construit depuis le référentiel */
export function atlasDirectory(db: DB, currentSite?: string) {
  const sites: Record<string, { name: string; category: string }> = {};
  for (const s of Object.values(db.entities)) if (s.type === "site") sites[s.id] = { name: s.name, category: s.f.kind || "Site" };
  if (currentSite && !sites[currentSite]) sites[currentSite] = { name: "Site", category: "Site" };
  const devices: Record<string, { id: string; name: string; kind: string; site?: string; ips: string[]; source: string }> = {};
  for (const e of Object.values(db.entities)) {
    if (e.type !== "infra" || e.f.status === "Décommissionné") continue;
    devices[e.id] = { id: e.id, name: e.name, kind: atlasKind(e), site: siteOf(db, e), ips: [e.f.ip].filter(Boolean), source: "Fiche DynMapSI" };
  }
  return { sites, devices, priority: currentSite ? [currentSite] : [] };
}

/** Remplace des identifiants de nœud partout dans le plan */
export function renameNodes(g: InfraGraph, map: Map<string, string>): InfraGraph {
  const r = (id?: string) => (id && map.has(id) ? map.get(id)! : id);
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, id: r(n.id)!, ...(n.parent ? { parent: r(n.parent) } : {}) })),
    links: g.links.map((l) => ({ ...l, a: r(l.a)!, b: r(l.b)! })),
    ...(g.peerPositions ? { peerPositions: g.peerPositions.map((p) => ({ ...p, block: r(p.block)!, node: r(p.node)! })) } : {}),
  };
}

/** Équipements ajoutés dans l'éditeur (identifiant « u:… ») qui doivent devenir des fiches */
export const newEquipment = (g: InfraGraph) => g.nodes.filter((n) => n.id.startsWith("u:") && !LOGICAL.includes(n.kind));

/**
 * Point 67 : les liaisons des schémas d'infrastructure entrent dans l'analyse
 * d'impact. Un équipement dépend de l'équipement réseau auquel il est relié ;
 * deux équipements réseau dépendent l'un de l'autre.
 */
export function infraEdges(db: DB): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const d of db.diagrams as Diagram[]) {
    if ((d.kind || "applicatif") !== "infrastructure" || !d.graph) continue;
    const kind = new Map(d.graph.nodes.map((n) => [n.id, n.kind]));
    for (const l of d.graph.links) {
      if (!db.entities[l.a] || !db.entities[l.b]) continue;
      const na = NETWORK.includes(kind.get(l.a) || ""), nb = NETWORK.includes(kind.get(l.b) || "");
      const why = `relié par le réseau (schéma « ${d.name} »)`;
      if (nb) out.push([l.a, l.b, why]);
      if (na) out.push([l.b, l.a, why]);
    }
  }
  return out;
}

// ---------------------------------------------------------------------
// Import draw.io (point 71) : toutes les pages, avec les propriétés des
// formes. Un fichier exporté d'Atlas ou de DynMapSI revient à l'identique ;
// une autre page devient un bloc, ses formes des équipements.
// ---------------------------------------------------------------------
const KIND_BY_LABEL: Record<string, string> = {
  "Lien vers un site": "siteLink", Commutateur: "switch", "Stack de commutateurs": "stack", PABX: "pabx", Internet: "internet", "Réseau BVPN": "bvpn", "Bloc / sous-carte": "bloc", "Pare-feu": "parefeu", Routeur: "routeur", "Routeur opérateur": "operateur", Passerelle: "passerelle", "Borne Wi-Fi": "wifi", "Serveur / VM": "serveur", Équipement: "autre",
};
const TYPE_BY_LABEL: Record<string, string> = { Cuivre: "cuivre", Fibre: "fibre", Rocade: "rocade", Radio: "radio", "Lien virtuel": "virtuel", "Routage L3": "routage", "Autre liaison": "autre" };
const STATE_BY_LABEL: Record<string, string> = { Confirmée: "confirme", "À vérifier": "averifier" };
const rid = () => "u:" + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const plain = (v: string | null) => (v || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();

export function importDrawio(xmlText: string, db: DB, site?: string): { graph: InfraGraph; pages: number; warnings: string[] } {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Fichier draw.io illisible");
  const pages = [...doc.querySelectorAll("diagram")];
  if (!pages.length) throw new Error("Aucune page dans ce fichier");
  if (pages.some((p) => !p.querySelector("mxGraphModel"))) throw new Error("Fichier draw.io compressé : dans draw.io, décochez Fichier → Propriétés → Compressé, puis enregistrez de nouveau");
  const g = emptyGraph();
  const warnings: string[] = [];
  const known = new Set(Object.values(db.entities).filter((e) => e.type === "infra").map((e) => e.id));
  const ids = new Set<string>();
  const keep = (id: string | null) => {
    const v = (id || "").trim();
    if (v && !ids.has(v) && (/^u:[a-zA-Z0-9-]{1,100}$/.test(v) || known.has(v) || /^[a-z]{2,6}-[A-Za-z0-9_-]{1,60}$/.test(v))) return v;
    return rid();
  };
  const blocks = new Map<string, string>(); // titre de page → identifiant du bloc
  pages.forEach((page, pi) => {
    const title = page.getAttribute("name") || `Page ${pi + 1}`;
    if (/^adressage$/i.test(title)) {
      // Lignes : Réseau | Préfixe | VLAN (la première est l'en-tête)
      const cells = [...page.querySelectorAll("object,mxCell")].map((c) => ({ id: c.getAttribute("id") || "", label: plain(c.getAttribute("label") ?? c.getAttribute("value")) }));
      const rows = new Map<number, string[]>();
      for (const c of cells) {
        const m = /^r(\d+)c(\d)$/.exec(c.id);
        if (m && +m[1] > 0) (rows.get(+m[1]) || rows.set(+m[1], []).get(+m[1])!)[+m[2]] = c.label;
      }
      for (const [, r] of [...rows.entries()].sort((a, b) => a[0] - b[0])) if (r[1]) g.nets.push({ id: rid(), name: r[0] || "", cidr: r[1], vlan: r[2] || "" });
      return;
    }
    let parent = "";
    if (pi > 0) {
      // Page d'un bloc : le bloc existe déjà sur le plan (export Atlas) ou il est créé
      const existing = g.nodes.find((n) => n.kind === "bloc" && n.name === title);
      parent = existing?.id || blocks.get(title) || "";
      if (!parent) {
        parent = rid();
        g.nodes.push({ id: parent, name: title.slice(0, 200), kind: "bloc", ip: "", x: 130 + (blocks.size % 4) * 285, y: 95 + Math.floor(blocks.size / 4) * 145 });
      }
      blocks.set(title, parent);
    }
    const cellOf = new Map<string, string>(); // id de la forme sur la page → identifiant du nœud
    const items = [...page.querySelectorAll("root > object, root > mxCell")];
    for (const it of items) {
      const cell = it.tagName === "object" ? it.querySelector("mxCell") : it;
      if (!cell || cell.getAttribute("vertex") !== "1" || cell.getAttribute("parent") !== "1") continue;
      const label = plain(it.getAttribute("label") ?? it.getAttribute("value") ?? cell.getAttribute("value"));
      const atlasId = it.getAttribute("AtlasId");
      const style = cell.getAttribute("style") || "";
      if (!label || /^text;/.test(style)) continue;
      if (atlasId && g.nodes.some((n) => n.id === atlasId)) {
        cellOf.set(it.getAttribute("id") || "", atlasId);
        continue; // le bloc ou l'équipement est déjà sur une autre page
      }
      const geo = cell.querySelector("mxGeometry");
      const kind = KIND_BY_LABEL[it.getAttribute("Type") || ""] || "autre";
      const id = keep(atlasId);
      ids.add(id);
      const name = (label.split("\n")[0] || "Équipement").slice(0, 200);
      const ip = (it.getAttribute("IP") || "").trim();
      const target = it.getAttribute("SiteCible") || undefined;
      const node: InfraGraph["nodes"][number] = { id, name, kind: kind === "siteLink" && !(target && db.entities[target]?.type === "site" && target !== site) ? "autre" : kind, ip: /^[0-9a-f.:/]+$/i.test(ip) ? ip : "", x: Math.round(Number(geo?.getAttribute("x") || 0) + 107), y: Math.round(Number(geo?.getAttribute("y") || 0) + 39) };
      if (it.getAttribute("Bloc") || parent) node.parent = it.getAttribute("Bloc") || parent;
      if (it.getAttribute("Etage")) node.floor = it.getAttribute("Etage")!.slice(0, 80);
      if (node.kind === "siteLink") node.targetSite = target;
      g.nodes.push(node);
      cellOf.set(it.getAttribute("id") || "", id);
    }
    for (const it of items) {
      const cell = it.tagName === "object" ? it.querySelector("mxCell") : it;
      if (!cell || cell.getAttribute("edge") !== "1") continue;
      const a = it.getAttribute("AppareilA") || cellOf.get(cell.getAttribute("source") || "");
      const b = it.getAttribute("AppareilB") || cellOf.get(cell.getAttribute("target") || "");
      if (!a || !b || a === b) continue;
      const v = (k: string) => (it.getAttribute(k) || "").slice(0, 100);
      g.links.push({ id: keep(it.getAttribute("AtlasId")), a, b, pa: v("PortA"), pb: v("PortB"), ia: v("IPA"), ib: v("IPB"), type: TYPE_BY_LABEL[it.getAttribute("Type") || ""] || "autre", status: STATE_BY_LABEL[it.getAttribute("Statut") || ""] || "averifier", vlan: v("VLAN"), note: (it.getAttribute("Note") || plain(it.getAttribute("label") ?? it.getAttribute("value"))).slice(0, 420) });
    }
  });
  // Liaisons dont une extrémité n'a pas été retrouvée
  const present = new Set(g.nodes.map((n) => n.id));
  const before = g.links.length;
  g.links = g.links.filter((l) => present.has(l.a) && present.has(l.b));
  if (g.links.length < before) warnings.push(`${before - g.links.length} liaison(s) sans extrémité retrouvée, ignorée(s)`);
  // Un bloc parent inconnu : l'équipement revient sur le plan du site
  for (const n of g.nodes) if (n.parent && !g.nodes.some((p) => p.id === n.parent && p.kind === "bloc")) delete n.parent;
  // Un équipement rattaché à une fiche d'un autre site devient un équipement à créer
  const ren = new Map<string, string>();
  for (const n of g.nodes) {
    const e = db.entities[n.id];
    if (!n.id.startsWith("u:") && (!e || e.type !== "infra" || (site && siteOf(db, e) && siteOf(db, e) !== site))) ren.set(n.id, rid());
  }
  return { graph: ren.size ? renameNodes(g, ren) : g, pages: pages.length, warnings };
}
