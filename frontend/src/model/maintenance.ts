// =====================================================================
// Maintenance (maquettes validées le 18 décembre) : état lu sur le
// serveur, sans être connecté ; dans la version de test, gardé dans le
// navigateur.
// =====================================================================
import { DEMO, api } from "../api";

export type Maintenance = { state: "open" | "scheduled" | "active"; start?: string | null; end?: string | null };
type Action = { action: "schedule" | "now" | "extend" | "cancel" | "reopen"; start?: string; end?: string; minutes?: number };

const KEY = "dynmapsi.demo.maintenance";
function demoRead(): Maintenance {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!m?.state) return { state: "open" };
    const active = m.state === "active" || (m.state === "scheduled" && Date.parse(m.start) <= Date.now());
    return { state: active ? "active" : "scheduled", start: m.start, end: m.end };
  } catch {
    return { state: "open" };
  }
}
function demoWrite(m: any) {
  try {
    if (m) localStorage.setItem(KEY, JSON.stringify(m));
    else localStorage.removeItem(KEY);
  } catch {
    /* version de test : réglage de la session */
  }
}

export async function readMaintenance(): Promise<Maintenance> {
  if (DEMO) return demoRead();
  const r = await fetch("/api/maintenance", { credentials: "same-origin", cache: "no-store" });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

export async function changeMaintenance(a: Action): Promise<Maintenance> {
  const v = await apply(a);
  // Les bandeaux de l'application se mettent à jour aussitôt
  window.dispatchEvent(new CustomEvent("dynsi:maintenance-changed"));
  return v;
}

async function apply(a: Action): Promise<Maintenance> {
  if (!DEMO) return api.put("/api/admin/maintenance", a);
  const cur = demoRead();
  const now = Date.now();
  if (a.action === "schedule" || a.action === "now") {
    const start = a.action === "now" ? new Date(now).toISOString() : a.start!;
    if (!start || !a.end) throw new Error("Indiquez l'heure de fermeture et l'heure de retour");
    if (a.action === "schedule" && Date.parse(start) < now - 60_000) throw new Error("L'heure de fermeture est déjà passée : utilisez « Fermer maintenant »");
    if (Date.parse(a.end) <= Date.parse(start)) throw new Error("L'heure de retour doit suivre l'heure de fermeture");
    demoWrite({ state: a.action === "now" ? "active" : "scheduled", start, end: a.end });
  } else if (a.action === "extend") {
    if (cur.state === "open") throw new Error("Aucune maintenance en cours");
    const end = a.end || new Date(Math.max(Date.parse(cur.end || ""), now) + (a.minutes || 15) * 60_000).toISOString();
    if (Date.parse(end) <= Date.parse(cur.start || "")) throw new Error("L'heure de retour doit suivre l'heure de fermeture");
    let raw: any = {};
    try {
      raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    } catch {
      /* rien de gardé */
    }
    demoWrite({ ...raw, end });
  } else demoWrite(null);
  return demoRead();
}

/** « vers 18 h 30 », « vendredi 18 décembre » */
export const hour = (s?: string | null) => (s ? new Date(s).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ").replace(/^0/, "") : "");
export const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) : "");
export const sameDay = (a?: string | null, b?: string | null) => !!a && !!b && new Date(a).toDateString() === new Date(b).toDateString();
export function when(m: Maintenance) {
  const today = sameDay(m.start, new Date().toISOString());
  return `${today ? "aujourd'hui" : `le ${day(m.start)}`} de ${hour(m.start)} à ${hour(m.end)}${sameDay(m.start, m.end) ? "" : ` (${day(m.end)})`}`;
}
