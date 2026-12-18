// =====================================================================
// Reprise d'Atlas (point 70, maquette validée le 17 décembre)
// L'export d'Atlas (archive .zip ou son fichier web/rpfr.js) est lu dans
// le navigateur ; on prépare la reprise (sites, équipements réseau et
// serveurs, plan IP) que le serveur applique en une seule fois.
// Données réelles : rien n'est gardé dans le navigateur.
// =====================================================================

import { unzipSync, strFromU8 } from "fflate";
import type { DB, Entity } from "./types";
import { matchSite } from "./infraNet";

export type Book = {
  title?: string;
  sites: Record<string, { name: string; category: string; base?: string }>;
  groups?: Record<string, { name: string; site: string }>;
  devices: { id: string; site: string; name: string; aliases?: string[]; roles?: string[]; ips?: string[] }[];
  nets?: { site: string; group?: string; cidr: string; vlan?: number | string | null; historic?: boolean }[];
};

export type SiteAction = "match" | "create" | "skip" | "choose";
export type SiteRow = { key: string; name: string; category: string; devices: number; action: SiteAction; target: string; kind: string; country: string; close: boolean; already: boolean };
export type Group = { key: string; label: string; roles: string[]; kind: string; include: boolean; count: number; retained: boolean };
export type Existing = { atlasId: string; atlasName: string; entity: string; adds: string[] };
export type Prepared = { file: string; source: string; label: string; total: number; sites: SiteRow[]; groups: Group[]; deviceGroup: Map<string, string>; existing: Map<string, Existing>; already: Set<string>; book: Book };

export const SITE_KINDS = ["Siège", "Datacenter", "Dépôt pétrolier", "Station-service", "Agence", "Cloud"];
export const INFRA_KINDS = ["Serveur physique", "Machine virtuelle", "Cluster / hyperviseur", "Équipement réseau", "Pare-feu", "Stockage / sauvegarde", "Annuaire", "Terminal / IoT"];
const CAT: Record<string, string> = { "stations-fr": "Station France", "stations-es": "Station Espagne", depots: "Dépôt", agences: "Agence", sites: "Site principal", telephones: "Téléphones" };
export const catLabel = (c: string) => CAT[c] || c || "—";

/** Le tri du 14 décembre : équipements réseau et serveurs, dans cet ordre de priorité */
const RETAINED: { key: string; label: string; roles: string[]; kind: string }[] = [
  { key: "parefeu", label: "Pare-feu", roles: ["Pare-feu"], kind: "Pare-feu" },
  { key: "reseau", label: "Routeur de station, routeur, commutateur, passerelle, borne Wi-Fi", roles: ["Routeur de station", "Routeur", "Commutateur", "Équipement réseau", "Point d’accès Wi-Fi", "Point d'accès Wi-Fi", "Passerelle", "Passerelle virtuelle"], kind: "Équipement réseau" },
  { key: "hyperviseur", label: "Hyperviseur", roles: ["Hyperviseur"], kind: "Cluster / hyperviseur" },
  { key: "vm", label: "Machine virtuelle", roles: ["Machine virtuelle"], kind: "Machine virtuelle" },
  { key: "annuaire", label: "Contrôleur de domaine", roles: ["Contrôleur de domaine"], kind: "Annuaire" },
  { key: "stockage", label: "Stockage", roles: ["Stockage"], kind: "Stockage / sauvegarde" },
  { key: "serveur", label: "Serveur", roles: ["Serveur"], kind: "Serveur physique" },
];
const OTHERS: { key: string; label: string; roles: string[] }[] = [
  { key: "tpe", label: "TPE", roles: ["TPE autonome", "TPE"] },
  { key: "carburant", label: "Terminaux carburant", roles: ["Terminal carburant"] },
  { key: "imprimante", label: "Imprimantes", roles: ["Imprimante", "Imprimante / autre"] },
  { key: "sanstype", label: "Équipements sans type", roles: ["Équipement", "(aucun)"] },
  { key: "caisse", label: "Caisses", roles: ["Caisse", "Caisse snack"] },
  { key: "pda", label: "EDBOS / PDA", roles: ["EDBOS / PDA"] },
  { key: "poste", label: "Postes de travail", roles: ["Poste de travail"] },
];

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const siteId = (key: string) => "sit-atl" + key.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 52);
export const deviceId = (id: string) => "inf-atl" + id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 52);
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Lit l'archive d'Atlas (.zip) ou son fichier rpfr.js */
export async function readAtlasExport(file: File): Promise<{ book: Book; source: string }> {
  if (file.size > 60 * 1024 * 1024) throw new Error("Fichier trop volumineux");
  let text = "";
  if (/\.zip$/i.test(file.name)) {
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /(^|\/)web\/rpfr\.js$/i.test(f.name) || /(^|\/)rpfr\.js$/i.test(f.name) });
    const name = Object.keys(files).sort((a, b) => a.length - b.length)[0];
    if (!name) throw new Error("Cette archive ne contient pas le plan IP d'Atlas (web/rpfr.js)");
    text = strFromU8(files[name]);
  } else text = await file.text();
  const m = /window\.RPFR_BOOK\s*=\s*/.exec(text);
  let book: Book;
  try {
    book = JSON.parse((m ? text.slice(m.index + m[0].length) : text).trim().replace(/;\s*$/, ""));
  } catch {
    throw new Error("Fichier illisible : ce n'est pas un export d'Atlas");
  }
  if (!book || typeof book.sites !== "object" || !Array.isArray(book.devices)) throw new Error("Ce n'est pas un export d'Atlas (sites et équipements introuvables)");
  const d = /(\d{4})-(\d{2})-(\d{2})/.exec(file.name);
  return { book, source: d ? `${d[1]}-${d[2]}-${d[3]}` : new Date(file.lastModified || Date.now()).toISOString().slice(0, 10) };
}

const roleOf = (roles?: string[]) => (roles && roles.length ? roles : ["(aucun)"]);

export function prepare(db: DB, book: Book, file: string, source: string): Prepared {
  const [y, mo, da] = source.split("-");
  const label = `Reprise Atlas ${da}/${mo}`;
  void y;
  const devicesBySite = new Map<string, number>();
  for (const d of book.devices) devicesBySite.set(d.site, (devicesBySite.get(d.site) || 0) + 1);
  const sites: SiteRow[] = Object.entries(book.sites).map(([key, s]) => {
    const already = !!db.entities[siteId(key)];
    const target = already ? siteId(key) : matchSite(db, s.name);
    const close = !!target && !already && norm(db.entities[target]?.name || "") !== norm(s.name);
    const kind = s.category === "stations-fr" || s.category === "stations-es" ? "Station-service" : s.category === "depots" ? "Dépôt pétrolier" : s.category === "agences" ? "Agence" : s.category === "sites" ? (/si[eè]ge|montpellier/i.test(s.name) ? "Siège" : "Dépôt pétrolier") : "";
    const country = s.category === "stations-es" || /girona|espa/i.test(s.name) ? "Espagne" : "France";
    const action: SiteAction = target ? "match" : s.category === "telephones" || !kind ? "choose" : "create";
    return { key, name: s.name, category: s.category, devices: devicesBySite.get(key) || 0, action, target: target || "", kind, country, close, already };
  });
  // Les « À choisir » en premier, puis les nouveaux, puis par nom
  const rank: Record<SiteAction, number> = { choose: 0, create: 1, match: 2, skip: 3 };
  sites.sort((a, b) => rank[a.action] - rank[b.action] || a.name.localeCompare(b.name, "fr"));

  const groups: Group[] = [...RETAINED.map((g) => ({ ...g, include: true, count: 0, retained: true })), ...OTHERS.map((g) => ({ ...g, kind: "Terminal / IoT", include: false, count: 0, retained: false })), { key: "autres", label: "Autres", roles: [], kind: "Terminal / IoT", include: false, count: 0, retained: false }];
  const deviceGroup = new Map<string, string>();
  for (const d of book.devices) {
    const roles = roleOf(d.roles);
    const g = groups.find((x) => x.retained && x.roles.some((r) => roles.includes(r))) || groups.find((x) => !x.retained && x.roles.includes(roles[0])) || groups[groups.length - 1];
    g.count++;
    deviceGroup.set(d.id, g.key);
  }
  // Fiches déjà au référentiel : même identifiant (reprise précédente), même nom ou même adresse
  const infra = Object.values(db.entities).filter((e) => e.type === "infra");
  const byName = new Map(infra.map((e) => [norm(e.name), e] as const));
  const byIp = new Map(infra.filter((e) => e.f.ip).map((e) => [String(e.f.ip), e] as const));
  const existing = new Map<string, Existing>();
  const already = new Set<string>();
  for (const d of book.devices) {
    if (db.entities[deviceId(d.id)]) {
      already.add(d.id);
      continue;
    }
    const e: Entity | undefined = byName.get(norm(d.name)) || (d.ips || []).map((ip) => byIp.get(ip)).find(Boolean);
    if (!e) continue;
    const adds: string[] = [];
    if (!e.f.site) adds.push("le site");
    if (!e.f.ip && (d.ips || []).some((ip) => IPV4.test(ip))) adds.push("l'adresse IP");
    existing.set(d.id, { atlasId: d.id, atlasName: d.name, entity: e.id, adds });
  }
  return { file, source, label, total: book.devices.length, sites, groups, deviceGroup, existing, already, book };
}

/** Où va chaque site : son identifiant dans DynMapSI, ou rien (non repris, à choisir) */
export function siteTarget(r: SiteRow): string {
  return r.action === "match" ? r.target : r.action === "create" ? siteId(r.key) : "";
}

export function summary(p: Prepared) {
  const inc = new Set(p.groups.filter((g) => g.include).map((g) => g.key));
  const sitesTo = new Map(p.sites.map((r) => [r.key, siteTarget(r)] as const));
  let fresh = 0, complete = 0, noSite = 0, retained = 0;
  for (const d of p.book.devices) {
    if (!inc.has(p.deviceGroup.get(d.id)!)) continue;
    retained++;
    if (p.already.has(d.id)) continue;
    if (!sitesTo.get(d.site)) {
      noSite++;
      continue;
    }
    if (p.existing.has(d.id)) complete++;
    else fresh++;
  }
  const nets = (p.book.nets || []).filter((n) => !n.historic && sitesTo.get(n.site));
  return {
    sites: p.sites.length,
    match: p.sites.filter((r) => r.action === "match").length,
    create: p.sites.filter((r) => r.action === "create").length,
    choose: p.sites.filter((r) => r.action === "choose").length,
    skip: p.sites.filter((r) => r.action === "skip").length,
    retained,
    fresh,
    complete,
    already: [...p.already].filter((id) => inc.has(p.deviceGroup.get(id)!)).length,
    noSite,
    nets: nets.length,
    netSites: new Set(nets.map((n) => n.site)).size,
  };
}

export type Payload = {
  source: string;
  label: string;
  sites: { id: string; name: string; kind: string; country: string; atlasId: string }[];
  devices: { id: string; name: string; kind: string; ip: string; site: string; aliases: string[]; atlasId: string }[];
  complete: { id: string; site: string; ip: string }[];
  nets: { site: string; nets: { cidr: string; vlan: string; name: string }[] }[];
};

export function payload(p: Prepared): Payload {
  const sitesTo = new Map(p.sites.map((r) => [r.key, siteTarget(r)] as const));
  const kindOf = new Map(p.groups.filter((g) => g.include).map((g) => [g.key, g.kind] as const));
  const out: Payload = { source: p.source, label: p.label, sites: [], devices: [], complete: [], nets: [] };
  for (const r of p.sites) if (r.action === "create") out.sites.push({ id: siteId(r.key), name: r.name, kind: r.kind, country: r.country, atlasId: r.key });
  for (const d of p.book.devices) {
    const kind = kindOf.get(p.deviceGroup.get(d.id)!);
    const site = sitesTo.get(d.site);
    if (!kind || !site || p.already.has(d.id)) continue;
    const ip = (d.ips || []).find((x) => IPV4.test(x)) || "";
    const ex = p.existing.get(d.id);
    if (ex) {
      if (ex.adds.length) out.complete.push({ id: ex.entity, site, ip });
    } else out.devices.push({ id: deviceId(d.id), name: d.name, kind, ip, site, aliases: (d.aliases || []).filter((a) => a !== d.name).slice(0, 10), atlasId: d.id });
  }
  const bySite = new Map<string, Payload["nets"][number]["nets"]>();
  for (const n of p.book.nets || []) {
    const site = sitesTo.get(n.site);
    if (n.historic || !site) continue;
    (bySite.get(site) || bySite.set(site, []).get(site)!).push({ cidr: n.cidr, vlan: n.vlan == null ? "" : String(n.vlan), name: p.book.groups?.[n.group || ""]?.name || "" });
  }
  out.nets = [...bySite.entries()].map(([site, nets]) => ({ site, nets }));
  return out;
}

/**
 * Données d'exemple pour la version de test : noms inventés, adresses de
 * documentation (192.0.2.0/24, 198.51.100.0/24). Les vraies données d'Atlas
 * ne vont que sur le serveur.
 */
export function sampleBook(): Book {
  const sites: Book["sites"] = { siege: { name: "Siège – Montpellier", category: "sites" } };
  const devices: Book["devices"] = [];
  const add = (site: string, n: number, roles: string[], name: string) => {
    for (let i = 1; i <= n; i++) devices.push({ id: `ex:${site}-${devices.length}`, site, name: `${name} ${i}`, roles, ips: [`192.0.2.${(devices.length % 250) + 2}`] });
  };
  ["Nord", "Sud", "Est", "Ouest", "Centre"].forEach((w, i) => {
    sites[`sta-ex${i}`] = { name: `Station Exemple-${w}`, category: "stations-fr" };
    add(`sta-ex${i}`, 1, ["Routeur de station"], `Routeur station Exemple-${w}`);
    add(`sta-ex${i}`, 2, ["TPE autonome"], `TPE Exemple-${w}`);
    add(`sta-ex${i}`, 1, ["Terminal carburant"], `Terminal Exemple-${w}`);
  });
  sites["sta-exes"] = { name: "Estación Ejemplo", category: "stations-es" };
  add("sta-exes", 1, ["Routeur de station"], "Router Ejemplo");
  sites["dep-ex"] = { name: "Dépôt Exemple-Sud", category: "depots" };
  add("dep-ex", 1, ["Pare-feu"], "Pare-feu Exemple-Sud");
  add("dep-ex", 2, ["Commutateur"], "Switch Exemple-Sud");
  sites["age-ex"] = { name: "Agence Exemple-Ouest", category: "agences" };
  add("age-ex", 1, ["Routeur"], "Routeur Agence Exemple");
  add("age-ex", 1, ["Imprimante"], "Imprimante Agence Exemple");
  sites["tel-ex"] = { name: "Lignes téléphoniques Exemple", category: "telephones" };
  add("tel-ex", 2, ["Téléphone IP"], "Téléphone Exemple");
  add("siege", 1, ["Pare-feu"], "Pare-feu Siège Exemple");
  add("siege", 3, ["Serveur"], "Serveur Exemple");
  add("siege", 2, ["Hyperviseur"], "Hyperviseur Exemple");
  add("siege", 2, ["Machine virtuelle"], "VM Exemple");
  add("siege", 1, ["Contrôleur de domaine"], "Annuaire Exemple");
  add("siege", 1, ["Stockage"], "Baie de stockage Exemple");
  add("siege", 3, ["Poste de travail"], "Poste Exemple");
  return {
    title: "Exemple (données inventées)",
    sites,
    devices,
    groups: { g1: { name: "Serveurs (exemple)", site: "siege" }, g2: { name: "Postes (exemple)", site: "siege" } },
    nets: [
      { site: "siege", group: "g1", cidr: "192.0.2.0/24", vlan: 10 },
      { site: "siege", group: "g2", cidr: "198.51.100.0/24", vlan: 20 },
    ],
  };
}
