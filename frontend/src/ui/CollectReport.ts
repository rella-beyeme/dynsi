import type { DB } from "../model/types";
import { collectReport, pct, type CollectRow } from "../model/collect";
import { solutionInUnit } from "../model/solution";

// =====================================================================
// Bilan de collecte à transmettre (point 82) : une page à imprimer ou à
// enregistrer en PDF, et le même tableau en CSV pour Excel.
// =====================================================================

const esc = (s: any) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const today = () => new Date().toLocaleDateString("fr-FR");

export function openCollectReport(db: DB): boolean {
  const { rows, all } = collectReport(db);
  const deadline = db.settings?.collect?.deadline;
  const tr = (r: CollectRow, strong = false) =>
    `<tr${strong ? ' class="t"' : ""}><td>${esc(r.name)}</td><td class="n">${r.total}</td><td class="n">${r.essentialsOk} <span class="m">(${pct(r.essentialsOk, r.total)} %)</span></td><td class="n">${r.toValidate}</td><td class="n">${r.dsiToDo}</td></tr>`;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bilan de la collecte</title><style>
body{font-family:Inter,system-ui,sans-serif;color:#0f172a;margin:32px;font-size:12px}h1{font-size:22px;margin:0}
.m{color:#64748b;font-size:11px}table{width:100%;border-collapse:collapse;margin-top:16px}th{text-align:left;font-size:10.5px;text-transform:uppercase;color:#64748b;border-bottom:1px solid #cbd5e1;padding:6px}td{border-bottom:1px solid #eef0f3;padding:6px}.n{text-align:right;white-space:nowrap}
tr.t td{font-weight:700;border-top:2px solid #0f172a}.k{display:flex;gap:24px;margin:14px 0}.k div{border:1px solid #e5e7eb;border-radius:8px;padding:8px 12px}.k b{display:block;font-size:18px}
@media print{button{display:none}tr{break-inside:avoid}}
</style></head><body>
<button onclick="print()" style="float:right;padding:8px 14px">Imprimer / PDF</button>
<h1>Bilan de la collecte des outils</h1>
<div class="m">Dyneff · DynMapSI · établi le ${today()}${deadline ? ` · fin de la collecte le ${new Date(deadline).toLocaleDateString("fr-FR")}` : ""}</div>
<div class="k"><div>Fiches collectées<b>${all.total}</b></div><div>L'essentiel complété<b>${pct(all.essentialsOk, all.total)} %</b></div><div>À valider par la DSI<b>${all.toValidate}</b></div><div>À compléter par la DSI<b>${all.dsiToDo}</b></div></div>
<table><thead><tr><th>Direction</th><th class="n">Fiches</th><th class="n">L'essentiel complété</th><th class="n">À valider</th><th class="n">À compléter par la DSI</th></tr></thead>
<tbody>${rows.map((r) => tr(r)).join("")}${tr(all, true)}</tbody></table>
<p class="m">L'essentiel : qui l'utilise, son coût et à quel point on en dépend (criticité). À compléter par la DSI : hébergement, sécurité ou PRA non renseignés.
Une fiche utilisée par plusieurs directions compte dans chacune ; la dernière ligne compte chaque fiche une fois.</p>
</body></html>`;
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  return true;
}

export function collectReportCSV(db: DB) {
  const { rows, all } = collectReport(db);
  const line = (r: CollectRow) => [r.name, r.total, r.essentialsOk, pct(r.essentialsOk, r.total), r.toValidate, r.dsiToDo].map((v) => (/[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(";");
  const text = ["Direction;Fiches;L'essentiel complété;L'essentiel complété (%);À valider;À compléter par la DSI", ...rows.map(line), line(all)].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  a.download = `bilan-collecte-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

// ---------------------------------------------------------------------
// Point 123 (16 décembre, retour de Stéphane Bernardot) : une liste à faire
// circuler dans une société ou une direction. Pré-remplie avec les outils
// déjà connus pour elle, une colonne « On l'utilise ? » et des lignes vides.
// Une fois remplie, on la recolle dans « Déclarer en liste » : les « non »
// sont écartés, les outils connus reçoivent la structure, les autres sont créés.
// ---------------------------------------------------------------------
export function fillListRows(db: DB, unit: string): { name: string; editor: string; purpose: string }[] {
  const u = db.entities[unit];
  const isCompany = u?.f.kind === "Société du groupe";
  return Object.values(db.entities)
    .filter((a) => a.type === "application" && !a.f.allCompany && a.f.status !== "Décommissionnée")
    .filter((a) =>
      isCompany
        ? [...(a.f.userEntities || []), ...(a.f.userServices || []), ...(a.f.contractEntities || []), a.f.contractEntity].includes(unit)
        : solutionInUnit(db, a, unit)
    )
    .sort((a, b) => a.name.localeCompare(b.name, "fr"))
    .map((a) => ({ name: a.name, editor: a.f.editor || "", purpose: String(a.f.businessPurpose || "").replace(/\s+/g, " ").slice(0, 200) }));
}

export function fillListCSV(db: DB, unit: string) {
  const u = db.entities[unit];
  const cell = (v: any) => (/[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
  const rows = fillListRows(db, unit);
  const blank = Array.from({ length: 25 }, () => ["", "", "", ""]);
  const text = [
    "Outil;Éditeur;On l'utilise ? (oui / non);À quoi il sert",
    ...rows.map((r) => [r.name, r.editor, "", r.purpose].map(cell).join(";")),
    ...blank.map((r) => r.join(";")),
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  a.download = `outils-a-verifier-${(u?.name || unit).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-")}.csv`;
  a.click();
  return rows.length;
}
