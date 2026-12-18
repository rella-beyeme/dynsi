// =====================================================================
// Maintenance (maquettes validées le 18 décembre)
// Un administrateur programme ou ouvre une maintenance dans Paramètres :
// les autres personnes voient la page de maintenance, les administrateurs
// gardent l'accès pour vérifier avant de rouvrir.
// État gardé dans app_setting (clé « maintenance ») :
//   { state: "scheduled" | "active", start, end, by, at }
// =====================================================================
import { q } from "./db.js";
import { audit } from "./audit.js";

let cache = { at: 0, value: null };
export async function readMaintenance(force = false) {
  if (!force && Date.now() - cache.at < 3000) return cache.value;
  const value = (await q("SELECT value FROM app_setting WHERE key='maintenance'")).rows[0]?.value || null;
  cache = { at: Date.now(), value };
  return value;
}
const forget = () => (cache = { at: 0, value: null });

/** Ouverte, programmée ou en cours : une maintenance programmée commence toute seule à son heure */
export function view(m, now = Date.now()) {
  if (!m?.state) return { state: "open" };
  const active = m.state === "active" || (m.state === "scheduled" && Date.parse(m.start) <= now);
  return { state: active ? "active" : "scheduled", start: m.start || null, end: m.end || null };
}

const ADMIN = new Set(["admin", "superadmin"]);
/** Après requireAuth : pendant une maintenance, seules les personnes administratrices passent */
export async function maintenanceGuard(req, res, next) {
  try {
    const v = view(await readMaintenance());
    if (v.state !== "active" || ADMIN.has(req.session.user.role)) return next();
    res.status(503).json({ error: "DynMapSI est en maintenance.", code: "MAINTENANCE", start: v.start, end: v.end });
  } catch (e) {
    next(e);
  }
}

export async function publicStatus(req, res, next) {
  try {
    res.set("Cache-Control", "no-store");
    res.json(view(await readMaintenance()));
  } catch (e) {
    next(e);
  }
}

const iso = (v) => {
  const t = Date.parse(String(v || ""));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const hm = (s) => new Date(s).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" });

/** Paramètres › Maintenance : programmer, fermer maintenant, repousser le retour, annuler, rouvrir */
export async function setMaintenance(req, res, next) {
  try {
    const b = req.body || {};
    const now = Date.now();
    const cur = view(await readMaintenance(true));
    const who = req.session.user.display_name || req.session.user.username;
    let value = null;
    let text = "";
    if (b.action === "schedule" || b.action === "now") {
      const start = b.action === "now" ? new Date(now).toISOString() : iso(b.start);
      const end = iso(b.end);
      if (!start || !end) return res.status(400).json({ error: "Indiquez l'heure de fermeture et l'heure de retour" });
      if (b.action === "schedule" && Date.parse(start) < now - 60_000) return res.status(400).json({ error: "L'heure de fermeture est déjà passée : utilisez « Fermer maintenant »" });
      if (Date.parse(end) <= Date.parse(start)) return res.status(400).json({ error: "L'heure de retour doit suivre l'heure de fermeture" });
      if (Date.parse(end) - Date.parse(start) > 7 * 86400_000) return res.status(400).json({ error: "Une maintenance dure au plus 7 jours" });
      value = { state: b.action === "now" ? "active" : "scheduled", start, end, by: who, at: new Date(now).toISOString() };
      text = b.action === "now" ? `DynMapSI fermé aux utilisateurs, retour prévu le ${hm(end)}` : `Maintenance programmée du ${hm(start)} au ${hm(end)}`;
    } else if (b.action === "extend") {
      const minutes = Number(b.minutes);
      const end = iso(b.end);
      if (cur.state === "open") return res.status(409).json({ error: "Aucune maintenance en cours" });
      const m = await readMaintenance(true);
      let newEnd;
      if (end) newEnd = end;
      else if ([15, 30, 60].includes(minutes)) newEnd = new Date(Math.max(Date.parse(m.end), now) + minutes * 60_000).toISOString();
      else return res.status(400).json({ error: "Durée invalide" });
      if (Date.parse(newEnd) <= Date.parse(m.start)) return res.status(400).json({ error: "L'heure de retour doit suivre l'heure de fermeture" });
      value = { ...m, end: newEnd, by: who, at: new Date(now).toISOString() };
      text = `Retour prévu repoussé au ${hm(newEnd)}`;
    } else if (b.action === "cancel" || b.action === "reopen") {
      if (cur.state === "open") return res.json({ state: "open" });
      text = cur.state === "active" ? "DynMapSI rouvert aux utilisateurs" : "Maintenance programmée annulée";
    } else return res.status(400).json({ error: "Action inconnue" });
    if (value) await q("INSERT INTO app_setting (key, value, updated_by) VALUES ('maintenance',$1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(), updated_by=EXCLUDED.updated_by", [JSON.stringify(value), who]);
    else await q("DELETE FROM app_setting WHERE key='maintenance'");
    forget();
    await audit(req, "modification", "modèle", "maintenance", { text }, "Maintenance");
    res.json(view(value));
  } catch (e) {
    next(e);
  }
}
