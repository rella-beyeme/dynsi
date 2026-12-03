import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import { DEVICE_STATUS, PRA_NEEDS, TYPES, fieldsFor } from "../model/schema";
import { deviceKinds } from "../model/catalog";
import { praPlan, qty, stock } from "../model/infra";
import { Badge, Btn, Card, Empty, EntityLink, Icon, Stat, fmtValue, openEntity } from "../ui/kit";
import { ImportModal } from "./Referential";
import FleetGrid from "./FleetGrid";

// =====================================================================
// Parc & PRA : combien de postes, de PC cyber, de téléphones, où, dans quel
// état ; et, site par site, ce qu'il faut en cas de PRA face au stock.
// =====================================================================

const STATUS_COLOR: Record<string, string> = { "En stock": "#018752", Attribué: "#1d4ed8", "Réservé PRA": "#7c3aed", "En réparation": "#d97706", Réformé: "#94a3b8" };

export default function Fleet() {
  const db = useStore((s) => s.db);
  const canWrite = useStore((s) => s.canWrite);
  const [tab, setTab] = useState<"parc" | "tableau" | "pra">("parc");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [site, setSite] = useState("");
  const [q, setQ] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [lifeOnly, setLifeOnly] = useState(false);
  const devices = byType(db, "device");
  const sites = byType(db, "site");
  const defs = fieldsFor("device").filter((d) => d.list);

  // Cycle de vie : garanties qui se terminent et renouvellements prévus dans les 3 mois
  const soon = (v?: string) => !!v && new Date(v).getTime() - Date.now() < 90 * 864e5;
  const lifecycle = devices.filter((d) => d.f.status !== "Réformé" && (soon(d.f.warrantyEnd) || soon(d.f.renewalDate)));
  const rows = useMemo(() => {
    const n = q.toLowerCase();
    return devices.filter((d) => (!lifeOnly || lifecycle.includes(d)) && (!kind || d.f.kind === kind) && (!status || d.f.status === status) && (!site || d.f.site === site) && (!n || d.name.toLowerCase().includes(n) || String(d.f.assignedTo || "").toLowerCase().includes(n) || String(d.f.serial || "").toLowerCase().includes(n) || String(d.f.inventoryNumber || "").toLowerCase().includes(n)));
  }, [devices, kind, status, site, q, lifeOnly]);

  const inStock = stock(db, (d) => d.f.status === "En stock");
  const cyber = devices.filter((d) => String(d.f.kind).startsWith("PC cyber"));
  const plan = useMemo(() => praPlan(db), [db]);
  const missing = plan.lines.reduce((s, l) => s + l.missing, 0);

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Parc & PRA</h1>
          <p className="muted">Le matériel de Dyneff : postes, PC cyber, téléphones. Où il est, dans quel état, et ce qu'il manque pour tenir un PRA site par site.</p>
        </div>
        {canWrite("device") && (
          <div className="row gap-s">
            <Btn icon="Upload" onClick={() => setImportOpen(true)}>
              Importer (Excel/CSV)
            </Btn>
            <Btn kind="primary" icon="Plus" onClick={() => (window as any).__create("device", { status: "En stock" })}>
              Nouveau matériel
            </Btn>
          </div>
        )}
      </div>

      <div className="stats">
        <Stat label="Matériel recensé" value={devices.reduce((s, d) => s + qty(d), 0)} sub={`${devices.length} fiche(s), lots compris`} icon="Laptop" tone="#0f172a" />
        <Stat label="PC cyber" value={cyber.reduce((s, d) => s + qty(d), 0)} sub={`${cyber.filter((d) => d.f.kind === "PC cyber « Internet »").reduce((s, d) => s + qty(d), 0)} « Internet » · ${cyber.filter((d) => d.f.kind === "PC cyber « réseau »").reduce((s, d) => s + qty(d), 0)} « réseau »`} icon="ShieldCheck" />
        <Stat label="En stock" value={inStock.reduce((s, [, n]) => s + n, 0)} sub={inStock.filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).slice(0, 3).join(" · ") || "rien en stock"} icon="Box" />
        <Stat label="Garantie ou renouvellement" value={lifecycle.length} sub="dans les 3 mois (ou dépassé)" icon="CalendarX" tone={lifecycle.length ? "#d97706" : undefined} onClick={() => (setTab("parc"), setQ(""), setLifeOnly(true))} />
        <Stat label="Manque pour le PRA" value={missing} sub={`${plan.lines.length} besoin(s) déclarés sur les sites`} icon="TriangleAlert" tone={missing ? "#EF3125" : undefined} onClick={() => setTab("pra")} />
      </div>

      <div className="tabs">
        <button className={tab === "parc" ? "on" : ""} onClick={() => setTab("parc")}>
          Parc matériel <span className="cnt">{devices.length}</span>
        </button>
        {canWrite("device") && (
          <button className={tab === "tableau" ? "on" : ""} onClick={() => setTab("tableau")}>
            Saisie en tableau
          </button>
        )}
        <button className={tab === "pra" ? "on" : ""} onClick={() => setTab("pra")}>
          Besoins en cas de PRA <span className="cnt">{plan.lines.length}</span>
        </button>
      </div>

      {(tab === "parc" || tab === "tableau") && (
        <>
          <div className="toolbar">
            <div className="input-icon">
              <Icon name="Search" size={15} />
              <input placeholder="Nom, personne, n° de série ou d'inventaire…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Type : tous</option>
              {deviceKinds().map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">État : tous</option>
              {DEVICE_STATUS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <select value={site} onChange={(e) => setSite(e.target.value)}>
              <option value="">Site : tous</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {lifeOnly && (
              <button className="chip on" onClick={() => setLifeOnly(false)}>
                Garantie ou renouvellement proche ×
              </button>
            )}
            <span className="grow" />
            <span className="muted small">{rows.reduce((s, d) => s + qty(d), 0)} matériel(s) · les serveurs et équipements réseau sont dans « Capacité des serveurs »</span>
          </div>
          {tab === "tableau" ? (
            <FleetGrid devices={rows} />
          ) : (
          <div className="card">
            {rows.length === 0 ? (
              <Empty icon="Laptop" title="Aucun matériel">
                Ajoutez le matériel un par un, ou par lot (une fiche avec une quantité), ou importez l'inventaire existant depuis un fichier Excel.
              </Empty>
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Nom</th>
                    {defs.map((d) => (
                      <th key={d.key}>{d.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.id} className="clickable" onClick={() => openEntity(d.id)}>
                      <td>
                        <b>{d.name}</b>
                        {(d.f.serial || d.f.inventoryNumber) && <div className="muted small mono">{[d.f.inventoryNumber, d.f.serial].filter(Boolean).join(" · ")}</div>}
                      </td>
                      {defs.map((c) => (
                        <td key={c.key}>{c.key === "status" ? <Badge color={STATUS_COLOR[d.f.status] || "#64748b"}>{d.f.status || "—"}</Badge> : c.key === "quantity" ? qty(d) : fmtValue(c, d.f[c.key], db)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          )}
        </>
      )}

      {tab === "pra" && (
        <div className="grid-2">
          <Card title="Site par site : besoin et matériel sur place">
            <p className="muted small">Le besoin se renseigne dans la fiche de chaque site (section « Besoins en cas de PRA »). Le matériel compté est celui du site « réservé PRA » ou « en stock ».</p>
            {plan.lines.length === 0 ? (
              <Empty icon="MapPin" title="Aucun besoin PRA renseigné">
                Ouvrez un site (agence, siège…) et indiquez combien de PC cyber, de portables et de téléphones il faut en cas de PRA.
                {canWrite("site") && (
                  <div className="mt-m">
                    <Btn icon="MapPin" onClick={() => (window as any).__create("site", { kind: "Agence", country: "France" })}>
                      Nouveau site
                    </Btn>
                  </div>
                )}
              </Empty>
            ) : (
              <table className="tbl compact">
                <thead>
                  <tr>
                    <th>Site</th>
                    <th>Matériel</th>
                    <th>Besoin</th>
                    <th>Sur place</th>
                    <th>Manque</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.lines.map((l) => (
                    <tr key={l.site.id + l.kind}>
                      <td>
                        <EntityLink e={l.site} />
                      </td>
                      <td>{l.kind}</td>
                      <td className="num">{l.need}</td>
                      <td className="num">{l.here}</td>
                      <td className="num">{l.missing ? <Badge color="#EF3125">il en manque {l.missing}</Badge> : <Badge color="#018752">couvert</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card title="Stock disponible ailleurs">
            <p className="muted small">Matériel « en stock » sur les autres sites : ce qu'on peut déplacer pour combler les manques.</p>
            <ul className="linklist">
              {PRA_NEEDS.map(([, k]) => {
                const need = plan.lines.filter((l) => l.kind === k).reduce((s, l) => s + l.missing, 0);
                const spare = plan.spare.get(k) || 0;
                return (
                  <li key={k}>
                    <Icon name={TYPES.device.icon} size={14} style={{ color: TYPES.device.color }} />
                    <span className="grow">{k}</span>
                    <span className="small">
                      {spare} disponible(s){need ? " · " : ""}
                      {need > 0 && (spare >= need ? <Badge color="#018752">assez pour combler</Badge> : <Badge color="#EF3125">il faudra en acheter {need - spare}</Badge>)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      )}
      {importOpen && <ImportModal type="device" onClose={() => setImportOpen(false)} sample={"Nom;Type de matériel;État;Quantité;Numéro de série\nPC cyber Internet 01;PC cyber « Internet »;Réservé PRA;1;5CG1234\nLot portables neufs;PC portable;En stock;10;"} />}
    </div>
  );
}
