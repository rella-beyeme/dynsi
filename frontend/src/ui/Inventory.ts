import type { DB, Entity } from "../model/types";
import { annualCost, solTypeLabel, solutionDirections } from "../model/solution";

// =====================================================================
// Inventaire annuel pour l'audit (point 35) : les solutions en service,
// par direction, avec ce qui est arrivé et ce qui a été arrêté dans
// l'année. Une page à imprimer ou à enregistrer en PDF, sans mise en forme
// à refaire chaque année.
// =====================================================================

const esc = (s: any) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const eur = (v: number) => (v ? v.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }) : "—");
const yearOf = (d?: string) => (d ? Number(String(d).slice(0, 4)) : undefined);

export function openInventory(db: DB, year: number) {
  const apps = Object.values(db.entities).filter((e) => e.type === "application" && e.f.status !== "En projet");
  const arrived = apps.filter((a) => yearOf(a.f.goLive) === year || (!a.f.goLive && yearOf(a.createdAt) === year));
  const stopped = apps.filter((a) => a.f.status === "Décommissionnée" && (yearOf(a.f.decommission) === year || (!a.f.decommission && yearOf(a.updatedAt) === year)));
  const live = apps.filter((a) => a.f.status !== "Décommissionnée");
  const dirName = (a: Entity) => {
    if (a.f.allCompany) return "Toute l'entreprise";
    const d = solutionDirections(db, a);
    return d.length ? d.map((x) => db.entities[x]?.name).join(", ") : "Sans direction renseignée";
  };
  const groups = new Map<string, Entity[]>();
  for (const a of live) {
    const k = a.f.allCompany ? "Toute l'entreprise" : (solutionDirections(db, a)[0] && db.entities[solutionDirections(db, a)[0]]?.name) || "Sans direction renseignée";
    groups.set(k, [...(groups.get(k) || []), a]);
  }
  const total = live.reduce((s, a) => s + annualCost(a.f), 0);
  const row = (a: Entity) =>
    `<tr><td><b>${esc(a.name)}</b>${a.f.otherNames ? `<div class="m">${esc(a.f.otherNames)}</div>` : ""}</td><td>${esc(a.f.editor || "—")}</td><td>${esc(solTypeLabel(a.f) || "—")}</td><td>${esc(a.f.criticality || "—")}</td><td>${esc(a.f.hosting || "—")}</td><td class="n">${eur(annualCost(a.f))}</td></tr>`;
  const head = `<tr><th>Solution</th><th>Éditeur</th><th>Type</th><th>Criticité</th><th>Hébergement</th><th class="n">Coût annuel</th></tr>`;
  const list = (items: Entity[], withDir = false) =>
    items.length
      ? `<table><thead>${withDir ? head.replace("<th>Éditeur</th>", "<th>Direction</th><th>Éditeur</th>") : head}</thead><tbody>${items
          .sort((x, y) => x.name.localeCompare(y.name, "fr"))
          .map((a) => (withDir ? row(a).replace("</td><td>", `</td><td>${esc(dirName(a))}</td><td>`) : row(a)))
          .join("")}</tbody></table>`
      : `<p class="m">Aucune.</p>`;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Inventaire des solutions ${year}</title><style>
body{font-family:Inter,system-ui,sans-serif;color:#0f172a;margin:32px;font-size:12px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:26px 0 8px;border-bottom:2px solid #EF3125;padding-bottom:4px}h3{font-size:13px;margin:16px 0 6px}
.m{color:#64748b;font-size:11px}table{width:100%;border-collapse:collapse;margin-bottom:8px}th{text-align:left;font-size:10.5px;text-transform:uppercase;color:#64748b;border-bottom:1px solid #cbd5e1;padding:5px 6px}td{border-bottom:1px solid #eef0f3;padding:5px 6px;vertical-align:top}.n{text-align:right;white-space:nowrap}
.k{display:flex;gap:24px;margin:14px 0}.k div{border:1px solid #e5e7eb;border-radius:8px;padding:8px 12px}.k b{display:block;font-size:18px}@media print{button{display:none}h2{break-after:avoid}tr{break-inside:avoid}}
</style></head><body>
<button onclick="print()" style="float:right;padding:8px 14px">Imprimer / PDF</button>
<h1>Inventaire des solutions — ${year}</h1><div class="m">Dyneff · DynMapSI · établi le ${new Date().toLocaleDateString("fr-FR")}</div>
<div class="k"><div>En service<b>${live.length}</b></div><div>Arrivées en ${year}<b>${arrived.length}</b></div><div>Arrêtées en ${year}<b>${stopped.length}</b></div><div>Coût annuel connu<b>${eur(total)}</b></div></div>
<h2>Arrivées en ${year}</h2>${list(arrived, true)}
<h2>Arrêtées en ${year}</h2>${list(stopped, true)}
<h2>En service, par direction</h2>${[...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "fr"))
    .map(([k, v]) => `<h3>${esc(k)} <span class="m">· ${v.length} solution(s)</span></h3>${list(v)}`)
    .join("")}
</body></html>`;
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
