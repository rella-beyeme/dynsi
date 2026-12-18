// =====================================================================
// Calculs de la fiche Solution — mêmes règles que DynMap
// (vue SQL application_metrics), recalculées côté navigateur.
// =====================================================================
import type { Alternative, DB, Entity } from "./types";

const n = (v: any) => (v === undefined || v === null || v === "" ? 0 : Number(v) || 0);

/** Coût annuel : abonnement, ou achat amorti + maintenance ; plus les autres coûts. */
export function annualCost(f: Record<string, any>): number {
  let base = 0;
  if (f.costModel === "Abonnement") base = n(f.subscriptionAnnual);
  else if (f.costModel === "Licence achetée + maintenance") base = n(f.licensePurchase) / (n(f.amortizationYears) || 3) + n(f.maintenanceAnnual);
  else if (f.costModel === "Développement interne") base = n(f.maintenanceAnnual);
  const total = base + n(f.otherAnnualCosts);
  // Sans coût détaillé par la DSI, on prend le coût estimé par la direction
  return Math.round((total || n(f.annualEstimate)) * 100) / 100;
}

/** L'essentiel attendu d'un déclarant (16 décembre, point 87) : qui l'utilise, son coût, sa dépendance (criticité). */
export function essentials(f: Record<string, any>, name?: string): { ok: boolean; missing: string[] } {
  const types = Array.isArray(f.solutionType) ? f.solutionType : f.solutionType ? [f.solutionType] : [];
  const checks: [boolean, string][] = [
    [!!(name ?? true) && types.length > 0 && (!!f.ownerService || (f.userServices || []).length > 0 || !!f.allCompany), "qui l'utilise"],
    [annualCost(f) > 0 || f.costKind === "Gratuit" || f.costModel === "Gratuit" || f.funding === "Gratuite", "son coût"],
    // Point 87 (16 décembre) : la dépendance remplace la solution de repli, devenue facultative
    [known(f.criticality), "sa dépendance (criticité)"],
  ];
  const missing = checks.filter((c) => !c[0]).map((c) => c[1]);
  return { ok: !missing.length, missing };
}
export const monthlyCost = (f: Record<string, any>) => Math.round((annualCost(f) / 12) * 100) / 100;

export function realUsers(f: Record<string, any>): number | undefined {
  const parts = [f.realUsersAdmin, f.realUsersUser, f.realUsersReader].filter((x) => x !== undefined && x !== null && x !== "");
  return parts.length ? parts.reduce((s, x) => s + n(x), 0) : f.users !== undefined ? n(f.users) : undefined;
}

export function licenseUsage(f: Record<string, any>): number | undefined {
  const r = realUsers(f);
  return n(f.licensesTotal) > 0 && r !== undefined ? Math.round((1000 * r) / n(f.licensesTotal)) / 10 : undefined;
}

export function costPerRealUser(f: Record<string, any>): number | undefined {
  const r = realUsers(f);
  return r && r > 0 ? Math.round((monthlyCost(f) / r) * 100) / 100 : undefined;
}

/** Date limite de dénonciation = échéance − préavis. */
export function noticeDeadline(f: Record<string, any>): string | undefined {
  if (!f.contractEnd) return undefined;
  const d = new Date(f.contractEnd + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() - n(f.noticeMonths));
  return d.toISOString().slice(0, 10);
}

/** Une réponse « Je ne sais pas » ne compte pas comme renseignée. */
export const known = (v: unknown) => v !== undefined && v !== null && v !== "" && v !== "Je ne sais pas" && v !== "Ne sait pas";
/** PRA : la réponse du déclarant (« Un PRA existe : Oui ») ou la description saisie par la DSI. */
export const hasPra = (f: Record<string, any>) => f.praExists === "Oui" || !!f.pra;
/** Reconduction tacite : le réglage DSI s'il existe, sinon la réponse « Engagement » de la fiche. */
export function tacit(f: Record<string, any>): boolean | undefined {
  if (typeof f.tacitRenewal === "boolean") return f.tacitRenewal;
  if (f.commitment === "Engagement terminé (reconduction tacite)") return true;
  if (f.commitment === "Sans engagement" || f.commitment === "Engagé jusqu'à une date") return false;
  return undefined;
}

export const activeAlternatives = (f: Record<string, any>): Alternative[] => (Array.isArray(f.alternatives) ? f.alternatives : []).filter((a: Alternative) => (a?.status as string) !== "Écartée");

export function bestExit(f: Record<string, any>): { difficulty?: number; weeks?: number } {
  const alts = activeAlternatives(f);
  if (!alts.length) return {};
  const d = alts.map((a) => a.difficulty).filter((x) => x !== undefined) as number[];
  const w = alts.map((a) => a.transitionWeeks).filter((x) => x !== undefined) as number[];
  return { difficulty: d.length ? Math.min(...d) : undefined, weeks: w.length ? Math.min(...w) : undefined };
}

/** Complétude : les 10 questions de l'expression de besoin DynMap, 10 % chacune. */
/** Complétude d'une fiche. Pour un déclarant, les coûts (réservés à la DSI) ne comptent pas. */
export function completeness(f: Record<string, any>, opts: { declarant?: boolean } = {}): { score: number; missing: string[] } {
  let checks: [boolean, string][] = [
    [!!f.businessPurpose, "à quoi elle sert"],
    [!!f.ownerService && (f.userServices || []).length > 0, "direction propriétaire et services utilisateurs"],
    [f.costModel === "Gratuit" || f.costKind === "Gratuit" || annualCost(f) > 0, "coût"],
    [!!f.costModel, "abonnement ou licence"],
    [f.licensesTotal !== undefined && realUsers(f) !== undefined, "licences et utilisateurs"],
    [known(f.hosting) && (!!f.outageImpact || hasPra(f)), "hébergement et PRA"],
    [known(f.criticality), "criticité"],
    [f.vendorMonopoly !== undefined, "monopole de l'éditeur"],
    [activeAlternatives(f).length > 0, "solutions de repli"],
    [!!f.takeover && f.takeover !== "À trancher", "reprise possible"],
  ];
  // Déclarant : le coût détaillé et la reprise sont complétés par la DSI (point 49)
  if (opts.declarant) checks = checks.filter(([, l]) => l !== "coût" && l !== "abonnement ou licence" && l !== "reprise possible");
  return { score: Math.round((checks.filter((c) => c[0]).length / checks.length) * 100), missing: checks.filter((c) => !c[0]).map((c) => c[1]) };
}

/** Score de risque de dépendance (0 à 100), pondérations reprises de DynMap. */
export function riskScore(f: Record<string, any>): number {
  const alts = activeAlternatives(f);
  const best = bestExit(f).difficulty ?? 3;
  let s = ({ Vitale: 30, Élevée: 22, Moyenne: 12, Faible: 5 } as Record<string, number>)[f.criticality as string] ?? 10;
  if (f.vendorMonopoly) s += 15;
  if (!alts.length) s += 10;
  s += ({ 5: 10, 4: 7, 3: 4 } as Record<number, number>)[best] ?? 0;
  s += ({ Impossible: 10, Prestataire: 4, Interne: 0, "Les deux": 0, "À trancher": 5 } as Record<string, number>)[f.takeover] ?? 5;
  if (!hasPra(f)) s += 8;
  if (f.backup !== true) s += 4;
  if (f.reversibility !== true && !f.dataExport) s += 5;
  s += ({ Élevé: 8, Moyen: 3 } as Record<string, number>)[f.vendorRisk] ?? 0;
  if (f.managedBy === "Service métier" || f.managedBy === "Ne sait pas") s += 5;
  return Math.min(100, s);
}

/** Types d'une solution : une liste (plusieurs cases possibles) ; l'ancien format texte est accepté. */
export const solTypes = (f: Record<string, any>): string[] => (Array.isArray(f.solutionType) ? f.solutionType : f.solutionType ? [f.solutionType] : []);
export const solTypeLabel = (f: Record<string, any>) => solTypes(f).join(" · ");

export const isPending = (e?: Entity) => e?.type === "application" && e.f.validation === "À valider";
/** Fiche modifiée par un déclarant, à relire par la DSI (ou question en attente de réponse) */
export const needsReview = (e?: Entity) => e?.type === "application" && !!e.f.review;
/** Outil critique « isolé » (cas de Bob) : vital ou élevé, sans solution de repli,
 *  géré hors DSI ou sans responsable technique connu. */
export function isolatedCritical(e: Entity): string[] {
  const f = e.f;
  if (e.type !== "application" || !["Vitale", "Élevée"].includes(f.criticality) || f.status === "Décommissionnée") return [];
  const why: string[] = [];
  if (!activeAlternatives(f).length) why.push("aucune solution de repli");
  if (f.managedBy === "Service métier" || f.managedBy === "Ne sait pas" || !f.managedBy) why.push(f.managedBy ? `gérée par : ${f.managedBy.toLowerCase()}` : "personne ne la gère côté technique");
  if (!hasPra(f) && f.backup !== true) why.push("ni PRA ni sauvegarde connus");
  if (f.regulatory) why.push("obligation réglementaire liée");
  return why.length >= 2 ? why : [];
}
/** Direction propriétaire et directions utilisatrices d'une solution */
export function solutionDirections(db: DB, e: Entity): string[] {
  const out = new Set<string>();
  for (const a of [e.f.ownerService, ...(e.f.userServices || [])]) {
    const d = directionOf(db, a);
    if (d && d.f.kind === "Direction") out.add(d.id);
  }
  // Société utilisatrice liée à une filiale : la direction de la filiale (16 décembre)
  const ents = e.f.userEntities || [];
  if (ents.length)
    for (const x of Object.values(db.entities))
      if (x.type === "actor" && x.f.filiale && x.f.company && ents.includes(x.f.company)) {
        const d = directionOf(db, x.id);
        if (d && d.f.kind === "Direction") out.add(d.id);
      }
  return [...out];
}

/** La solution concerne-t-elle cette direction (avec ses départements) ou ce département ? « Toute l'entreprise » compte partout. */
export function solutionInUnit(db: DB, e: Entity, unit: string): boolean {
  if (e.f.allCompany) return true;
  if (db.entities[unit]?.f.kind === "Direction") return solutionDirections(db, e).includes(unit);
  // Une direction rattachée compte les outils de ses équipes (point 119) : un outil du Dispatch compte pour le Wholesale.
  // Une filiale compte aussi les outils de sa société du groupe (16 décembre).
  const u = db.entities[unit];
  if (u?.f.filiale && u.f.company && (e.f.userEntities || []).includes(u.f.company)) return true;
  return [e.f.ownerService, ...(e.f.userServices || [])].some((a) => a && isWithin(db, a, unit));
}

/** Le service « actorId » est-il « unit » ou rattaché à lui, à n'importe quel niveau ? */
export function isWithin(db: DB, actorId: string, unit: string): boolean {
  let a: string | undefined = actorId;
  for (let i = 0; a && i < 8; i++) {
    if (a === unit) return true;
    a = db.entities[a]?.f.parent;
  }
  return false;
}

/** Chemin d'un service dans l'organigramme : « Commerce produits pétroliers › Wholesale › Dispatch » */
export function unitPath(db: DB, actorId: string): string {
  const parts: string[] = [];
  let a: string | undefined = actorId;
  for (let i = 0; a && db.entities[a] && i < 8; i++) {
    parts.unshift(db.entities[a].name);
    a = db.entities[a].f.parent;
  }
  return parts.join(" › ");
}

/** Direction d'un service (l'acteur lui-même s'il est une direction). */
export function directionOf(db: DB, actorId?: string): Entity | undefined {
  let a = actorId ? db.entities[actorId] : undefined;
  let guard = 0;
  while (a && a.f.kind !== "Direction" && a.f.parent && guard++ < 6) a = db.entities[a.f.parent];
  return a;
}

export const euro = (v?: number, digits = 0) =>
  v === undefined || v === null || Number.isNaN(v) ? "—" : Number(v).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: digits, minimumFractionDigits: digits });
