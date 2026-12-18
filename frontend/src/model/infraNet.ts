// =====================================================================
// Schémas d'infrastructure dans DynMapSI (maquettes A à F validées le
// 17 décembre) : vocabulaire, familles de couleurs, adressage, analyse
// d'impact, exports draw.io et image, import des plans Atlas.
// Le plan garde le format d'Atlas (nœuds, liaisons, réseaux, repères) :
// les plans déjà dessinés et les fichiers de Valentin restent lisibles.
// =====================================================================

import type { DB, Entity, InfraGraph } from "./types";
import { siteOf } from "./infraPlan";

export type INode = InfraGraph["nodes"][number] & { rack?: string; u?: number; h?: number; zone?: string };
export type ILink = InfraGraph["links"][number];
export type INet = InfraGraph["nets"][number] & { gateway?: string };
export type IRack = { id: string; name: string; floor?: string; units: number };
export type IMark = { id: string; kind: "line" | "text"; x: number; y: number; x2?: number; y2?: number; text: string };
export type IInv = { id: string; ips: string[]; ports: string[]; source: string };
export type Plan = InfraGraph & { racks?: IRack[]; floors?: string[]; marks?: IMark[]; inventory?: IInv[] };

/** Familles d'équipements : mêmes teintes que les bandes de la Cartographie */
export const FAMILIES = {
  acces: { label: "Accès et opérateurs", border: "#4A72B8", fill: "#EAF2FF" },
  secu: { label: "Sécurité", border: "#B42318", fill: "#FEF3F2" },
  reseau: { label: "Routage et commutation", border: "#3B8C5A", fill: "#ECFDF3" },
  serveur: { label: "Serveurs", border: "#667085", fill: "#F2F4F7" },
  poste: { label: "Postes et terminaux", border: "#7F56D9", fill: "#F9F5FF" },
} as const;
export type Family = keyof typeof FAMILIES;

/** Types d'éléments du plan (clés d'Atlas, libellés DynMapSI). « logical » : pas une fiche du référentiel. */
export const KINDS: { id: string; label: string; family: Family; logical?: boolean; u?: number }[] = [
  { id: "internet", label: "Internet", family: "acces", logical: true },
  { id: "bvpn", label: "Réseau opérateur (BVPN, SD-WAN)", family: "acces", logical: true },
  { id: "operateur", label: "Routeur opérateur", family: "acces", u: 1 },
  { id: "siteLink", label: "Lien vers un autre site", family: "acces", logical: true },
  { id: "parefeu", label: "Pare-feu", family: "secu", u: 1 },
  { id: "routeur", label: "Routeur", family: "reseau", u: 1 },
  { id: "switch", label: "Commutateur", family: "reseau", u: 1 },
  { id: "stack", label: "Stack de commutateurs", family: "reseau", u: 2 },
  { id: "wifi", label: "Borne Wi-Fi", family: "reseau" },
  { id: "passerelle", label: "Passerelle", family: "reseau", u: 1 },
  { id: "serveur", label: "Serveur / VM", family: "serveur", u: 2 },
  { id: "pabx", label: "PABX", family: "poste", u: 2 },
  { id: "autre", label: "Équipement", family: "poste", u: 1 },
  { id: "bloc", label: "Bloc (sous-plan)", family: "serveur", logical: true },
];
export const kindOf = (k: string) => KINDS.find((x) => x.id === k) || KINDS.find((x) => x.id === "autre")!;
export const familyOf = (k: string) => FAMILIES[kindOf(k).family];

export const LINK_TYPES: Record<string, string> = { cuivre: "Cuivre", fibre: "Fibre", rocade: "Rocade", radio: "Radio", virtuel: "Lien logique (VPN)", routage: "Routage", autre: "Autre" };
export const LINK_STATES: Record<string, string> = { confirme: "Confirmée", averifier: "À vérifier" };
export const linkStyle = (l: ILink) =>
  l.status === "averifier"
    ? { stroke: "#D97706", dash: "2 4", width: 2 }
    : l.type === "virtuel" || l.type === "routage"
      ? { stroke: "#4A72B8", dash: "6 5", width: 1.6 }
      : l.type === "fibre"
        ? { stroke: "#3B8C5A", dash: "", width: 2.2 }
        : l.type === "rocade"
          ? { stroke: "#7F56D9", dash: "", width: 2.2 }
          : { stroke: "#98A2B3", dash: "", width: 1.6 };

export const uid = (p: string) => p + ":" + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
export const emptyPlan = (): Plan => ({ nodes: [], links: [], nets: [] });

// ---------------------------------------------------------------------
// Adressage (point 52)
// ---------------------------------------------------------------------
const ip2n = (ip: string) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
};
export function parseCidr(c: string): { base: number; bits: number } | null {
  const [ip, b] = (c || "").trim().split("/");
  const n = ip2n(ip || "");
  const bits = b === undefined ? 32 : Number(b);
  if (n === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return { base: (n & mask) >>> 0, bits };
}
export function inNet(ip: string, net: { base: number; bits: number }) {
  const n = ip2n((ip || "").split("/")[0]);
  if (n === null) return false;
  const mask = net.bits === 0 ? 0 : (0xffffffff << (32 - net.bits)) >>> 0;
  return ((n & mask) >>> 0) === net.base;
}
/** Adresses connues du plan : celles des équipements et des deux bouts de chaque liaison */
export function planIps(g: Plan): { ip: string; owner: string }[] {
  const name = new Map(g.nodes.map((n) => [n.id, n.name]));
  const out: { ip: string; owner: string }[] = [];
  for (const n of g.nodes) if (n.ip) out.push({ ip: n.ip.split("/")[0], owner: n.name });
  for (const l of g.links) {
    if (l.ia) out.push({ ip: l.ia.split("/")[0], owner: name.get(l.a) || "" });
    if (l.ib) out.push({ ip: l.ib.split("/")[0], owner: name.get(l.b) || "" });
  }
  return out.filter((x, i, a) => ip2n(x.ip) !== null && a.findIndex((y) => y.ip === x.ip) === i);
}
export function netUsage(g: Plan, net: INet) {
  const p = parseCidr(net.cidr);
  if (!p) return { used: [] as { ip: string; owner: string }[], size: 0, pct: 0 };
  const used = planIps(g).filter((x) => inNet(x.ip, p));
  const size = p.bits >= 31 ? 2 ** (32 - p.bits) : 2 ** (32 - p.bits) - 2;
  return { used, size, pct: size ? Math.min(100, Math.round((used.length / size) * 100)) : 0 };
}
/** Incohérences entre le plan IP et le schéma */
export function addressingChecks(g: Plan): string[] {
  const nets = g.nets.map((n) => ({ n, p: parseCidr(n.cidr) })).filter((x) => x.p) as { n: INet; p: { base: number; bits: number } }[];
  const out: string[] = [];
  for (const n of g.nets) if (!parseCidr(n.cidr)) out.push(`La plage « ${n.cidr || "vide"} » (${n.name || "sans nom"}) n'est pas lisible.`);
  if (nets.length) for (const n of g.nodes) if (n.ip && ip2n(n.ip.split("/")[0]) !== null && !nets.some((x) => inNet(n.ip, x.p))) out.push(`« ${n.name} » a une adresse hors de toute plage du site.`);
  const vlans = new Set(g.nets.map((n) => String(n.vlan || "").trim()).filter(Boolean));
  if (g.nets.length) for (const v of new Set(g.links.map((l) => String(l.vlan || "").trim()).filter(Boolean))) for (const one of v.split(/[,; ]+/)) if (one && !vlans.has(one)) out.push(`Le VLAN ${one} est sur le plan mais pas dans l'adressage.`);
  return [...new Set(out)];
}
/**
 * Plan IP collé depuis Excel ou importé en CSV : une ligne par réseau.
 * La colonne qui contient une plage (a.b.c.d/nn) est reconnue seule ; les autres
 * colonnes sont lues d'après l'en-tête (réseau / nom, VLAN, passerelle).
 */
export function parseIpPlan(text: string): INet[] {
  const rows = text.split(/\r?\n/).map((l) => l.split(/\t|;|,(?=\S)/).map((c) => c.trim())).filter((r) => r.some(Boolean));
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.toLowerCase());
  const hasHead = !rows[0].some((c) => parseCidr(c) && c.includes("/"));
  const col = (re: RegExp) => (hasHead ? head.findIndex((h) => re.test(h)) : -1);
  let ci = col(/plage|cidr|r[ée]seau ip|subnet|adresse/);
  const vi = col(/vlan/), gi = col(/passerelle|gateway|gw/), ni = col(/nom|libell|r[ée]seau|usage|name/);
  const out: INet[] = [];
  for (const r of hasHead ? rows.slice(1) : rows) {
    let c = ci >= 0 ? r[ci] : "";
    if (!c || !parseCidr(c) || !c.includes("/")) c = r.find((x) => x.includes("/") && parseCidr(x)) || "";
    if (!c) continue;
    const name = (ni >= 0 && ni !== ci ? r[ni] : r.find((x) => x && x !== c && !/^\d+$/.test(x) && !parseCidr(x))) || "";
    out.push({ id: uid("net"), name: name.slice(0, 120), cidr: c, vlan: (vi >= 0 ? r[vi] : "").slice(0, 20), gateway: (gi >= 0 ? r[gi] : "").slice(0, 60) });
  }
  return out;
}

// ---------------------------------------------------------------------
// Analyse d'impact sur le plan (maquette B) : ce qui perd tout chemin vers
// une entrée du site (Internet, réseau opérateur, lien vers un autre site)
// quand un équipement tombe.
// ---------------------------------------------------------------------
const ENTRY = ["internet", "bvpn", "siteLink", "operateur"];
export function cutBy(g: Plan, id: string): string[] {
  const adj = new Map<string, string[]>();
  for (const l of g.links) {
    if (l.a === id || l.b === id) continue;
    (adj.get(l.a) || adj.set(l.a, []).get(l.a)!).push(l.b);
    (adj.get(l.b) || adj.set(l.b, []).get(l.b)!).push(l.a);
  }
  const seen = new Set<string>();
  const stack = g.nodes.filter((n) => ENTRY.includes(n.kind) && n.id !== id).map((n) => n.id);
  if (!stack.length) return [];
  while (stack.length) {
    const x = stack.pop()!;
    if (seen.has(x)) continue;
    seen.add(x);
    for (const y of adj.get(x) || []) if (!seen.has(y)) stack.push(y);
  }
  const linked = new Set(g.links.flatMap((l) => [l.a, l.b]));
  return g.nodes.filter((n) => n.id !== id && n.kind !== "bloc" && linked.has(n.id) && !seen.has(n.id)).map((n) => n.id);
}
/** Le chemin le plus court d'un élément vers Internet (question « Par où passe l'accès à Internet ? ») */
export function internetPath(g: Plan, from?: string): string[] {
  const adj = new Map<string, string[]>();
  for (const l of g.links) {
    (adj.get(l.a) || adj.set(l.a, []).get(l.a)!).push(l.b);
    (adj.get(l.b) || adj.set(l.b, []).get(l.b)!).push(l.a);
  }
  const net = g.nodes.find((n) => n.kind === "internet");
  if (!net) return [];
  // Parcours depuis Internet : tous les éléments par lesquels on y accède
  const prev = new Map<string, string>([[net.id, ""]]);
  const q = [net.id];
  while (q.length) {
    const x = q.shift()!;
    for (const y of adj.get(x) || []) if (!prev.has(y)) (prev.set(y, x), q.push(y));
  }
  if (from) {
    const out: string[] = [];
    for (let x: string | undefined = from; x; x = prev.get(x) || undefined) out.push(x);
    return prev.has(from) ? out : [];
  }
  return [...prev.keys()];
}

// ---------------------------------------------------------------------
// Point de départ d'un nouveau schéma (maquette D)
// ---------------------------------------------------------------------
export function fromSiteEquipment(db: DB, site: string): Plan {
  const g = emptyPlan();
  const list = Object.values(db.entities).filter((e) => e.type === "infra" && e.f.status !== "Décommissionné" && siteOf(db, e) === site);
  list.forEach((e, i) => g.nodes.push({ id: e.id, name: e.name, kind: kindFromEntity(e), ip: e.f.ip || "", x: 140 + (i % 4) * 230, y: 100 + Math.floor(i / 4) * 130 }));
  return g;
}
export function kindFromEntity(e: Entity): string {
  const k = String(e.f.kind || "");
  if (k === "Pare-feu") return "parefeu";
  if (k === "Équipement réseau") return /rout/i.test(e.name) ? "routeur" : /wi-?fi|borne/i.test(e.name) ? "wifi" : "switch";
  if (["Serveur physique", "Serveur IA (GPU)", "Machine virtuelle", "Cluster / hyperviseur", "Base de données", "Middleware / ETL", "Stockage / sauvegarde", "Annuaire"].includes(k)) return "serveur";
  return "autre";
}
/** Copie d'un plan type avec de nouveaux identifiants (chaque équipement deviendra une fiche du site) */
export function clonePlan(g: Plan): Plan {
  const map = new Map(g.nodes.map((n) => [n.id, uid("u")]));
  return {
    ...structuredClone(g),
    nodes: g.nodes.map((n) => ({ ...n, id: map.get(n.id)!, ...(n.parent ? { parent: map.get(n.parent) } : {}) })),
    links: g.links.map((l) => ({ ...l, id: uid("l"), a: map.get(l.a)!, b: map.get(l.b)! })),
    nets: g.nets.map((n) => ({ ...n, id: uid("net") })),
    peerPositions: undefined,
  };
}

// ---------------------------------------------------------------------
// Import d'un plan Atlas (.json, format « atlas.site-plan »)
// ---------------------------------------------------------------------
export type AtlasFile = { file: string; site: { id: string; name: string; category: string }; levels: string[]; plan: Plan; hasIp: boolean; counts: { nodes: number; links: number; nets: number; inventory: number } };
export function readAtlasPlan(file: string, text: string): AtlasFile {
  let d: any;
  try {
    d = JSON.parse(text);
  } catch {
    throw new Error(`${file} : fichier illisible`);
  }
  if (d?.format !== "atlas.site-plan" || !d.graph || !Array.isArray(d.graph.nodes) || !Array.isArray(d.graph.links)) throw new Error(`${file} : ce n'est pas un plan exporté d'Atlas`);
  const g = d.graph;
  const str = (v: any, n = 200) => String(v ?? "").slice(0, n);
  const num = (v: any) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
  const nodes: INode[] = g.nodes.slice(0, 6000).map((n: any) => ({ id: str(n.id, 120), name: str(n.name) || "Sans nom", kind: KINDS.some((k) => k.id === n.kind) ? n.kind : "autre", ip: str(n.ip, 60), x: num(n.x), y: num(n.y), ...(n.parent ? { parent: str(n.parent, 120) } : {}), ...(n.floor ? { floor: str(n.floor, 80) } : {}), ...(n.targetSite ? { targetSite: str(n.targetSite, 120) } : {}) }));
  const ids = new Set(nodes.map((n) => n.id));
  const links: ILink[] = g.links.filter((l: any) => ids.has(l.a) && ids.has(l.b)).slice(0, 20000).map((l: any) => ({ id: str(l.id, 120) || uid("l"), a: l.a, b: l.b, pa: str(l.pa, 100), pb: str(l.pb, 100), ia: str(l.ia, 60), ib: str(l.ib, 60), type: LINK_TYPES[l.type] ? l.type : "autre", status: l.status === "confirme" ? "confirme" : "averifier", vlan: str(l.vlan, 60), note: str(l.note, 420) }));
  const nets: INet[] = (Array.isArray(g.nets) ? g.nets : []).slice(0, 6000).map((n: any) => ({ id: str(n.id, 120) || uid("net"), cidr: str(n.cidr, 60), vlan: str(n.vlan, 20), name: str(n.name, 120) }));
  const marks: IMark[] = (Array.isArray(g.marks) ? g.marks : []).filter((m: any) => m && (m.kind === "line" || m.kind === "text")).map((m: any) => ({ id: str(m.id, 120) || uid("m"), kind: m.kind, x: num(m.x), y: num(m.y), ...(m.kind === "line" ? { x2: num(m.x2), y2: num(m.y2) } : {}), text: str(m.text, 200) }));
  const inv: IInv[] = (Array.isArray(d.inventory) ? d.inventory : []).filter((i: any) => i && ids.has(i.id)).slice(0, 6000).map((i: any) => ({ id: i.id, ips: (Array.isArray(i.ips) ? i.ips : []).slice(0, 200).map((x: any) => str(x, 60)), ports: (Array.isArray(i.ports) ? i.ports : []).slice(0, 500).map((x: any) => str(typeof x === "object" ? x?.name ?? JSON.stringify(x) : x, 120)), source: str(i.source, 120) }));
  const peers = (Array.isArray(g.peerPositions) ? g.peerPositions : []).filter((x: any) => x && ids.has(x.block) && ids.has(x.node)).map((x: any) => ({ block: x.block, node: x.node, x: num(x.x), y: num(x.y) }));
  const plan: Plan = { nodes, links, nets, ...(marks.length ? { marks } : {}), ...(peers.length ? { peerPositions: peers } : {}), ...(inv.length ? { inventory: inv } : {}) };
  const inventory = inv.length;
  const hasIp = nodes.some((n) => n.ip) || links.some((l) => l.ia || l.ib) || nets.length > 0 || inventory > 0;
  return { file, site: { id: str(d.site?.id, 120), name: str(d.site?.name) || file, category: str(d.site?.category, 60) }, levels: Array.isArray(d.levels) ? d.levels.map((x: any) => str(x, 80)) : [], plan, hasIp, counts: { nodes: nodes.length, links: links.length, nets: nets.length, inventory } };
}
/** Un équipement d'Atlas qui ne correspond à aucune fiche devient un équipement à créer (« u:… ») */
export function adoptAtlasIds(db: DB, g: Plan): Plan {
  const map = new Map<string, string>();
  for (const n of g.nodes) if (!n.id.startsWith("u:") && db.entities[n.id]?.type !== "infra") map.set(n.id, uid("u"));
  if (!map.size) return g;
  const r = (id?: string) => (id && map.has(id) ? map.get(id)! : id);
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, id: r(n.id)!, ...(n.parent ? { parent: r(n.parent) } : {}) })), links: g.links.map((l) => ({ ...l, a: r(l.a)!, b: r(l.b)! })), ...(g.peerPositions ? { peerPositions: g.peerPositions.map((p) => ({ ...p, block: r(p.block)!, node: r(p.node)! })) } : {}), ...(g.inventory ? { inventory: g.inventory.map((i) => ({ ...i, id: r(i.id)! })) } : {}) };
}
/** Site du référentiel pour un plan Atlas : même nom, ou nom qui contient l'autre (« Montpellier » → « Siège – Montpellier ») */
export function matchSite(db: DB, name: string): string {
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const n = norm(name);
  if (!n) return "";
  const sites = Object.values(db.entities).filter((e) => e.type === "site");
  return (sites.find((s) => norm(s.name) === n) || sites.find((s) => norm(s.name).split(" ").includes(n) || (n.split(" ").length > 1 && norm(s.name).includes(n))) || (/type|modele/.test(n) ? sites.find((s) => /modele/.test(norm(s.name)) && norm(s.name).split(" ").some((w) => w.length > 4 && n.includes(w.replace(/s$/, "")))) : undefined))?.id || "";
}

// ---------------------------------------------------------------------
// Exports : draw.io (relu à l'identique par l'import du point 71) et image
// ---------------------------------------------------------------------
const xml = (v: any) => String(v ?? "").replace(/[&<>"'\n]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", "\n": "&#10;" })[c]!);
const attrs = (o: Record<string, any>) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => ` ${k}="${xml(v)}"`).join("");
const CW = 214, CH = 78;
export function toDrawio(g: Plan, siteName: string): string {
  const blocks = g.nodes.filter((n) => n.kind === "bloc");
  const pages: [string, string][] = [["", siteName || "Plan"], ...blocks.map((b) => [b.id, b.name] as [string, string])];
  const out: string[] = [];
  pages.forEach(([parent, title], pi) => {
    const nodes = g.nodes.filter((n) => (n.parent || "") === parent);
    const here = new Set(nodes.map((n) => n.id));
    const cells: string[] = [];
    const minx = Math.min(0, ...nodes.map((n) => n.x - CW / 2)), miny = Math.min(0, ...nodes.map((n) => n.y - CH / 2));
    nodes.forEach((n, i) => {
      const f = familyOf(n.kind);
      cells.push(`<object id="n${pi}_${i}" label="${xml(n.name + "\n" + kindOf(n.kind).label)}"${attrs({ AtlasId: n.id, Type: kindOf(n.kind).label, IP: n.ip, Etage: n.floor, Bloc: n.parent, Site: n.targetSite })}><mxCell vertex="1" parent="1" style="rounded=1;arcSize=12;strokeWidth=1.5;whiteSpace=wrap;html=0;fontFamily=Helvetica;fontSize=12;fillColor=${f.fill};strokeColor=${f.border};"><mxGeometry x="${Math.round(n.x - CW / 2 - minx + 40)}" y="${Math.round(n.y - CH / 2 - miny + 40)}" width="${CW}" height="${CH}" as="geometry"/></mxCell></object>`);
    });
    const cell = new Map(nodes.map((n, i) => [n.id, `n${pi}_${i}`]));
    g.links.filter((l) => here.has(l.a) && here.has(l.b)).forEach((l, i) => {
      const s = linkStyle(l);
      cells.push(`<object id="e${pi}_${i}" label="${xml([l.pa, l.pb].filter(Boolean).join(" ↔ "))}"${attrs({ AtlasId: l.id, AppareilA: l.a, AppareilB: l.b, PortA: l.pa, PortB: l.pb, IPA: l.ia, IPB: l.ib, Type: LINK_TYPES[l.type] === "Lien logique (VPN)" ? "Lien virtuel" : l.type === "routage" ? "Routage L3" : LINK_TYPES[l.type] === "Autre" ? "Autre liaison" : LINK_TYPES[l.type], Statut: LINK_STATES[l.status], VLAN: l.vlan, Note: l.note })}><mxCell edge="1" parent="1" source="${cell.get(l.a)}" target="${cell.get(l.b)}" style="endArrow=none;edgeStyle=orthogonalEdgeStyle;strokeColor=${s.stroke};strokeWidth=${s.width};${s.dash ? "dashed=1;" : ""}"><mxGeometry relative="1" as="geometry"/></mxCell></object>`);
    });
    out.push(`<diagram id="p${pi}" name="${xml(title)}"><mxGraphModel grid="1" gridSize="10" page="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join("")}</root></mxGraphModel></diagram>`);
  });
  if (g.nets.length) {
    const rows = [["Réseau", "Préfixe", "VLAN"], ...g.nets.map((n) => [n.name, n.cidr, n.vlan])];
    const cells = rows.flatMap((r, ri) => r.map((v, ci) => `<mxCell id="r${ri}c${ci}" value="${xml(v)}" vertex="1" parent="1" style="text;html=0;whiteSpace=wrap;fontFamily=Helvetica;fontSize=12;${ri ? "" : "fontStyle=1;"}"><mxGeometry x="${40 + ci * 220}" y="${40 + ri * 28}" width="210" height="26" as="geometry"/></mxCell>`));
    out.push(`<diagram id="adressage" name="Adressage"><mxGraphModel grid="1" gridSize="10" page="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join("")}</root></mxGraphModel></diagram>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="DynMapSI" compressed="false" pages="${out.length}">${out.join("")}</mxfile>\n`;
}

/** Tracé orthogonal entre deux cartes (centres) : vertical, horizontal, vertical */
export function wire(ax: number, ay: number, bx: number, by: number, h = 50): string {
  const down = by >= ay;
  const y1 = ay + (down ? h / 2 : -h / 2), y2 = by + (down ? -h / 2 : h / 2);
  if (Math.abs(by - ay) < h) {
    const right = bx >= ax;
    return `M${ax + (right ? 85 : -85)},${ay} H${bx + (right ? -85 : 85)}`;
  }
  const my = (y1 + y2) / 2;
  return `M${ax},${y1} V${my} H${bx} V${y2}`;
}
