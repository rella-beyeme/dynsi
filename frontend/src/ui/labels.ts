// =====================================================================
// Étiquettes QR du matériel : une étiquette par fiche, à imprimer sur
// planche ou imprimante d'étiquettes. Le QR ouvre la fiche dans DynMapSI.
// =====================================================================
import QRCode from "qrcode";
import type { Entity } from "../model/types";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Adresse ouverte par le QR : la page du matériel avec la fiche ouverte */
export const ficheUrl = (e: Entity) => `${location.origin}${location.pathname}#/${e.type === "infra" ? "capacite" : "parc"}?fiche=${encodeURIComponent(e.id)}`;

export async function printLabels(list: Entity[], siteName: (id?: string) => string | undefined = () => undefined) {
  if (!list.length) return;
  // Fenêtre ouverte tout de suite (sinon bloquée par le navigateur), remplie ensuite
  const w = window.open("", "_blank", "width=820,height=900");
  if (!w) return alert("Autorisez les fenêtres pour DynMapSI afin d'imprimer les étiquettes.");
  const items = await Promise.all(
    list.map(async (e) => ({ e, svg: await QRCode.toString(ficheUrl(e), { type: "svg", margin: 0, errorCorrectionLevel: "M" }) }))
  );
  const cards = items
    .map(
      ({ e, svg }) => `<div class="lbl">
  <div class="qr">${svg}</div>
  <div class="txt">
    <div class="brand">Dyneff · DynMapSI</div>
    <div class="inv">${esc(e.f.inventoryNumber || "")}</div>
    <div class="name">${esc(e.name)}</div>
    <div class="meta">${[e.f.hardwareType || e.f.kind, e.f.serial ? `S/N ${e.f.serial}` : "", siteName(e.f.site) || ""].filter(Boolean).map(esc).join(" · ")}</div>
  </div>
</div>`
    )
    .join("\n");
  w.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Étiquettes (${list.length})</title>
<style>
  @page { size: A4; margin: 10mm; }
  body { font-family: "Segoe UI", system-ui, sans-serif; margin: 0; color: #0f172a; }
  .bar { padding: 10px 14px; background: #f5f6f8; border-bottom: 1px solid #e5e7eb; display: flex; gap: 10px; align-items: center; font-size: 13px; }
  .bar button { font: inherit; padding: 6px 12px; border-radius: 8px; border: 1px solid #EF3125; background: #EF3125; color: #fff; cursor: pointer; }
  .grid { display: grid; grid-template-columns: repeat(3, 63mm); gap: 4mm; padding: 8mm; }
  .lbl { width: 63mm; height: 30mm; border: 1px dashed #cbd5e1; border-radius: 2mm; display: flex; gap: 3mm; padding: 2.5mm; box-sizing: border-box; break-inside: avoid; overflow: hidden; }
  .qr { width: 25mm; height: 25mm; flex: none; }
  .qr svg { width: 100%; height: 100%; }
  .txt { min-width: 0; display: flex; flex-direction: column; gap: 0.6mm; }
  .brand { font-size: 6.5pt; color: #EF3125; font-weight: 700; letter-spacing: .02em; }
  .inv { font-size: 10pt; font-weight: 700; font-family: Consolas, monospace; }
  .name { font-size: 7.5pt; font-weight: 600; line-height: 1.15; max-height: 3.4em; overflow: hidden; }
  .meta { font-size: 6.5pt; color: #475569; line-height: 1.2; }
  @media print { .bar { display: none; } .grid { padding: 0; } .lbl { border-color: #e2e8f0; } }
</style></head><body>
<div class="bar"><b>${list.length} étiquette(s)</b><span>Format 63 × 30 mm, 3 par ligne. Le QR ouvre la fiche dans DynMapSI.</span><span style="flex:1"></span><button id="go">Imprimer</button></div>
<div class="grid">${cards}</div>
</body></html>`);
  w.document.close();
  // Pas de script dans la page (politique de sécurité) : le bouton est branché d'ici
  w.document.getElementById("go")?.addEventListener("click", () => w.print());
}
