// =====================================================================
// Infrastructure, parc et arrivées (fil rouge avec l'équipe de Lionel)
// - Capacité : serveur physique → VM → solutions, ce qui est alloué et ce qui reste ;
// - Parc : matériel par type, site et état ; besoins PRA par site comparés au stock ;
// - Arrivées : le profil de poste donne la liste du matériel et des accès à préparer.
// =====================================================================
import type { DB, Entity } from "./types";
import { DEVICE_KINDS, PRA_NEEDS } from "./schema";

const num = (v: any) => (v === undefined || v === null || v === "" ? 0 : Number(v) || 0);

export const isHost = (e: Entity) => e.type === "infra" && (e.f.kind === "Serveur physique" || e.f.kind === "Cluster / hyperviseur");
export const isVm = (e: Entity) => e.type === "infra" && e.f.kind === "Machine virtuelle";

/** Hôte d'une VM : champ « Hébergée sur », sinon lien « hébergé sur » vers un serveur ou un cluster. */
export function hostOf(db: DB, vm: Entity): Entity | undefined {
  if (vm.f.host && db.entities[vm.f.host]) return db.entities[vm.f.host];
  const r = db.relations.find((x) => x.kind === "hosted_on" && x.from === vm.id && db.entities[x.to] && isHost(db.entities[x.to]));
  return r ? db.entities[r.to] : undefined;
}

export const appsOn = (db: DB, infraId: string) =>
  db.relations.filter((r) => r.kind === "hosted_on" && r.to === infraId && db.entities[r.from]?.type === "application").map((r) => db.entities[r.from]);

export interface HostLoad {
  host: Entity;
  vms: Entity[];
  cpu: { total: number; used: number; physical: number; ratio: number };
  ram: { total: number; used: number };
  disk: { total: number; used: number };
  /** Ressources des VM non renseignées : la charge est sous-estimée */
  unknown: number;
}

export function hostLoads(db: DB): HostLoad[] {
  const all = Object.values(db.entities);
  const vms = all.filter(isVm);
  return all
    .filter(isHost)
    .map((host) => {
      const mine = vms.filter((v) => hostOf(db, v)?.id === host.id && v.f.status !== "Décommissionné");
      const ratio = num(host.f.cpuOvercommit) || 1;
      return {
        host,
        vms: mine,
        cpu: { physical: num(host.f.cpuCores), ratio, total: num(host.f.cpuCores) * ratio, used: mine.reduce((s, v) => s + num(v.f.vcpu), 0) },
        ram: { total: num(host.f.ramGb), used: mine.reduce((s, v) => s + num(v.f.vramGb), 0) },
        disk: { total: num(host.f.storageGb), used: mine.reduce((s, v) => s + num(v.f.vdiskGb), 0) },
        unknown: mine.filter((v) => !num(v.f.vcpu) && !num(v.f.vramGb)).length,
      };
    })
    .sort((a, b) => a.host.name.localeCompare(b.host.name, "fr"));
}

export const pct = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 100) : undefined);

/** VM sans hôte connu : à rattacher pour que la capacité soit juste. */
export const orphanVms = (db: DB) => Object.values(db.entities).filter((v) => isVm(v) && v.f.status !== "Décommissionné" && !hostOf(db, v));

// ---------------------------------------------------------------------
// Parc et PRA
// ---------------------------------------------------------------------
export const qty = (d: Entity) => Math.max(1, num(d.f.quantity) || 1);

/** Matériel par type, site et état : quantités */
export function stock(db: DB, filter: (d: Entity) => boolean = () => true) {
  const m = new Map<string, number>();
  for (const d of Object.values(db.entities)) if (d.type === "device" && filter(d)) m.set(d.f.kind, (m.get(d.f.kind) || 0) + qty(d));
  return DEVICE_KINDS.map((k) => [k, m.get(k) || 0] as const);
}

export interface PraLine {
  site: Entity;
  kind: string;
  need: number;
  /** réservé PRA ou en stock sur le site */
  here: number;
  missing: number;
}

/** Besoins PRA par site, comparés au matériel réservé PRA ou en stock sur place. */
export function praPlan(db: DB): { lines: PraLine[]; spare: Map<string, number> } {
  const devs = Object.values(db.entities).filter((d) => d.type === "device");
  const lines: PraLine[] = [];
  for (const site of Object.values(db.entities).filter((e) => e.type === "site")) {
    for (const [field, kind] of PRA_NEEDS) {
      const need = num(site.f[field]);
      if (!need) continue;
      const here = devs.filter((d) => d.f.site === site.id && d.f.kind === kind && (d.f.status === "Réservé PRA" || d.f.status === "En stock")).reduce((s, d) => s + qty(d), 0);
      lines.push({ site, kind, need, here, missing: Math.max(0, need - here) });
    }
  }
  // Stock disponible ailleurs que sur les sites qui en ont besoin : ce qu'on peut déplacer
  const spare = new Map<string, number>();
  for (const [, kind] of PRA_NEEDS) {
    const needSites = new Set(lines.filter((l) => l.kind === kind).map((l) => l.site.id));
    spare.set(kind, devs.filter((d) => d.f.kind === kind && d.f.status === "En stock" && !needSites.has(d.f.site)).reduce((s, d) => s + qty(d), 0));
  }
  return { lines: lines.sort((a, b) => b.missing - a.missing || a.site.name.localeCompare(b.site.name)), spare };
}

// ---------------------------------------------------------------------
// Arrivées
// ---------------------------------------------------------------------
export interface ArrivalTask {
  key: string;
  label: string;
  kind: "device" | "access" | "account" | "other";
  /** type de matériel (tâches matériel) */
  deviceKind?: string;
  appId?: string;
  handler?: string;
  email?: string;
  done: boolean;
  /** matériel remis pour cette arrivée */
  device?: Entity;
}

export function arrivalTasks(db: DB, a: Entity): ArrivalTask[] {
  const p = a.f.profile ? db.entities[a.f.profile] : undefined;
  const done = new Set<string>(a.f.done || []);
  const given = Object.values(db.entities).filter((d) => d.type === "device" && d.f.assignedArrival === a.id);
  const tasks: ArrivalTask[] = [];
  tasks.push({ key: "acc:compte", label: "Créer le compte Windows et Microsoft 365", kind: "account", handler: p?.f.handlerAccounts, email: p?.f.handlerAccountsEmail, done: done.has("acc:compte") });
  for (const k of (p?.f.devices || []) as string[]) {
    const dev = given.find((d) => d.f.kind === k);
    const phone = k === "Téléphone mobile";
    tasks.push({
      key: `dev:${k}`,
      label: `Fournir : ${k}`,
      kind: "device",
      deviceKind: k,
      handler: phone ? p?.f.handlerPhone || p?.f.handlerDevices : p?.f.handlerDevices,
      email: phone ? p?.f.handlerPhoneEmail || p?.f.handlerDevicesEmail : p?.f.handlerDevicesEmail,
      done: !!dev || done.has(`dev:${k}`),
      device: dev,
    });
  }
  for (const id of (p?.f.applications || []) as string[]) {
    const s = db.entities[id];
    if (!s) continue;
    tasks.push({ key: `app:${id}`, label: `Ouvrir l'accès : ${s.name}`, kind: "access", appId: id, handler: p?.f.handlerAccounts, email: p?.f.handlerAccountsEmail, done: done.has(`app:${id}`) });
  }
  if (p?.f.otherAccess)
    for (const line of String(p.f.otherAccess).split(/\n+/).map((x) => x.trim()).filter(Boolean))
      tasks.push({ key: `oth:${line.slice(0, 60)}`, label: line, kind: "other", handler: p?.f.handlerAccounts, email: p?.f.handlerAccountsEmail, done: done.has(`oth:${line.slice(0, 60)}`) });
  return tasks;
}

/** Profil reconnu à partir de l'intitulé d'emploi Silae */
export function profileForJob(db: DB, job?: string): Entity | undefined {
  if (!job) return undefined;
  const n = job.toLowerCase().trim();
  const profiles = Object.values(db.entities).filter((e) => e.type === "profile");
  return (
    profiles.find((p) => String(p.f.silaeJobs || "").split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean).includes(n)) ||
    profiles.find((p) => p.name.toLowerCase() === n) ||
    profiles.find((p) => String(p.f.silaeJobs || "").toLowerCase().split(/[,;]/).some((x) => x.trim() && n.includes(x.trim())))
  );
}
