import React, { useMemo, useState } from "react";
import { siegeDirections } from "../model/fields";
import { byType, useStore } from "../model/store";
import { orgUnits } from "../model/usage";
import { solutionInUnit } from "../model/solution";
import { appsOn, hostLoads, orphanVms, pct, type HostLoad } from "../model/infra";
import { Badge, Bar, Btn, Card, Empty, EntityLink, Icon, Stat, fmtDate, openEntity } from "../ui/kit";

// =====================================================================
// Capacité des serveurs : ce que chaque serveur physique a, ce qui est
// alloué aux VM, ce qui reste. Base de la projection de l'équipe infra.
// =====================================================================

const tone = (p?: number) => (p === undefined ? "#94a3b8" : p >= 90 ? "#EF3125" : p >= 75 ? "#d97706" : "#018752");
const go = (n: number) => (n >= 1024 ? `${(n / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} To` : `${n.toLocaleString("fr-FR")} Go`);

function Gauge({ label, used, total, fmt = (n: number) => n.toLocaleString("fr-FR"), note }: { label: string; used: number; total: number; fmt?: (n: number) => string; note?: string }) {
  const p = pct(used, total);
  return (
    <div className="cap-g">
      <div className="row between small">
        <span>{label}</span>
        <span className="muted">{total ? `${fmt(used)} / ${fmt(total)}` : "capacité non renseignée"}</span>
      </div>
      <Bar value={Math.min(100, p ?? 0)} color={tone(p)} height={8} />
      <div className="row between small">
        <b style={{ color: tone(p) }}>{p !== undefined ? `${p} %` : "—"}</b>
        <span className="muted">{total ? `reste ${fmt(Math.max(0, total - used))}${note ? ` · ${note}` : ""}` : ""}</span>
      </div>
    </div>
  );
}

export default function Capacity() {
  const db = useStore((s) => s.db);
  const canWrite = useStore((s) => s.canWrite);
  const allLoads = useMemo(() => hostLoads(db), [db]);
  // Filtre par direction ou département (point 2) : les serveurs qui hébergent ses solutions
  const units = useMemo(() => orgUnits(db), [db]);
  const [unit, setUnit] = useState("");
  const mine = useMemo(() => {
    if (!unit) return null;
    // « Dyneff siège » : les serveurs des solutions de toutes les directions du siège, sans les filiales
    const scope = unit === "__siege" ? siegeDirections(db) : [unit];
    const ids = new Set<string>();
    for (const a of byType(db, "application").filter((x) => scope.some((u) => solutionInUnit(db, x, u)))) {
      for (const h of a.f.hostedOn || []) ids.add(h);
      for (const r of db.relations) if (r.kind === "hosted_on" && r.from === a.id) ids.add(r.to);
    }
    return ids;
  }, [db, unit]);
  const loads = mine ? allLoads.filter((l) => mine.has(l.host.id) || l.vms.some((v) => mine.has(v.id))) : allLoads;
  const orphans = useMemo(() => orphanVms(db), [db]);
  const [sim, setSim] = useState({ vcpu: 4, ram: 16, disk: 100 });
  const [open, setOpen] = useState<string>();

  const totals = loads.reduce((t, l) => ({ cpu: t.cpu + l.cpu.total, ram: t.ram + l.ram.total, ramU: t.ramU + l.ram.used, disk: t.disk + l.disk.total, diskU: t.diskU + l.disk.used, vms: t.vms + l.vms.length }), { cpu: 0, ram: 0, ramU: 0, disk: 0, diskU: 0, vms: 0 });
  const cpuUsed = loads.reduce((s, l) => s + l.cpu.used, 0);
  const soon = loads.filter((l) => l.host.f.warrantyEnd && new Date(l.host.f.warrantyEnd).getTime() - Date.now() < 180 * 864e5);
  const fits = (l: HostLoad) => l.cpu.total - l.cpu.used >= sim.vcpu && l.ram.total - l.ram.used >= sim.ram && (l.disk.total === 0 || l.disk.total - l.disk.used >= sim.disk);

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Capacité des serveurs</h1>
          <p className="muted">Pour chaque serveur physique ou cluster : sa capacité, ce qui est alloué aux machines virtuelles, et ce qui reste avant de demander une nouvelle VM.</p>
          <select value={unit} onChange={(e) => setUnit(e.target.value)} title="Serveurs qui hébergent les solutions de cette direction ou de ce département" style={{ marginTop: 8 }}>
            <option value="">Toutes les directions</option>
            <option value="__siege">Dyneff siège (sans les filiales)</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {"\u00a0\u00a0\u00a0\u00a0".repeat(u.depth)}
                {u.name}
              </option>
            ))}
          </select>
        </div>
        {canWrite("infra") && (
          <div className="row gap-s">
            <Btn icon="Plus" onClick={() => (window as any).__create("infra", { kind: "Serveur physique", env: "Production", status: "Actif" })}>
              Serveur physique
            </Btn>
            <Btn kind="primary" icon="Plus" onClick={() => (window as any).__create("infra", { kind: "Machine virtuelle", env: "Production", status: "Actif" })}>
              Machine virtuelle
            </Btn>
          </div>
        )}
      </div>

      <div className="stats">
        <Stat label="Serveurs et clusters" value={loads.length} sub={`${totals.vms} VM rattachées`} icon="Server" tone="#0f172a" />
        <Stat label="Processeurs alloués" value={totals.cpu ? `${pct(cpuUsed, totals.cpu)} %` : "—"} sub={`${cpuUsed} vCPU sur ${totals.cpu} possibles`} icon="Gauge" tone={tone(pct(cpuUsed, totals.cpu))} />
        <Stat label="Mémoire allouée" value={totals.ram ? `${pct(totals.ramU, totals.ram)} %` : "—"} sub={`${go(totals.ramU)} sur ${go(totals.ram)}`} icon="Layers" tone={tone(pct(totals.ramU, totals.ram))} />
        <Stat label="Stockage alloué" value={totals.disk ? `${pct(totals.diskU, totals.disk)} %` : "—"} sub={`${go(totals.diskU)} sur ${go(totals.disk)}`} icon="Database" tone={tone(pct(totals.diskU, totals.disk))} />
        <Stat label="VM sans serveur connu" value={orphans.length} sub="à rattacher pour une capacité juste" icon="Ghost" tone={orphans.length ? "#d97706" : undefined} />
        <Stat label="Garanties à renouveler" value={soon.length} sub="échues ou dans moins de 6 mois" icon="CalendarX" tone={soon.length ? "#EF3125" : undefined} />
      </div>

      <div className="grid-2">
        <Card title="Une nouvelle VM tient-elle ?">
          <p className="muted small">Indiquez ce que demande la VM : les serveurs qui ont encore la place s'affichent en vert.</p>
          <div className="row gap-s wrap">
            <label className="small">
              vCPU
              <input type="number" min={1} value={sim.vcpu} onChange={(e) => setSim({ ...sim, vcpu: Number(e.target.value) || 0 })} style={{ width: 80 }} />
            </label>
            <label className="small">
              Mémoire (Go)
              <input type="number" min={1} value={sim.ram} onChange={(e) => setSim({ ...sim, ram: Number(e.target.value) || 0 })} style={{ width: 90 }} />
            </label>
            <label className="small">
              Disque (Go)
              <input type="number" min={0} value={sim.disk} onChange={(e) => setSim({ ...sim, disk: Number(e.target.value) || 0 })} style={{ width: 90 }} />
            </label>
          </div>
          <ul className="linklist mt-s">
            {loads.map((l) => (
              <li key={l.host.id}>
                <Icon name={fits(l) ? "CircleCheck" : "CircleX"} style={{ color: fits(l) ? "#018752" : "#EF3125" }} />
                <EntityLink e={l.host} />
                <span className="grow" />
                <span className="muted small">
                  reste {Math.max(0, l.cpu.total - l.cpu.used)} vCPU · {go(Math.max(0, l.ram.total - l.ram.used))}
                </span>
              </li>
            ))}
          </ul>
          {!loads.length && <p className="muted small">Ajoutez d'abord les serveurs physiques avec leur capacité.</p>}
        </Card>
        <Card title="À rattacher ou à surveiller">
          <ul className="alerts">
            {orphans.slice(0, 8).map((v) => (
              <li key={v.id}>
                <Icon name="Ghost" style={{ color: "#d97706" }} />
                <div className="grow">
                  <EntityLink e={v} />
                  <div className="muted small">VM sans serveur physique : renseignez « Hébergée sur ».</div>
                </div>
              </li>
            ))}
            {soon.map((l) => (
              <li key={l.host.id}>
                <Icon name="CalendarX" style={{ color: "#EF3125" }} />
                <div className="grow">
                  <EntityLink e={l.host} />
                  <div className="muted small">Garantie jusqu'au {fmtDate(l.host.f.warrantyEnd)}</div>
                </div>
              </li>
            ))}
            {loads
              .filter((l) => l.unknown > 0)
              .map((l) => (
                <li key={"u" + l.host.id}>
                  <Icon name="CircleHelp" style={{ color: "#64748b" }} />
                  <div className="grow">
                    <EntityLink e={l.host} />
                    <div className="muted small">{l.unknown} VM sans ressources renseignées : la charge est sous-estimée.</div>
                  </div>
                </li>
              ))}
          </ul>
          {!orphans.length && !soon.length && !loads.some((l) => l.unknown) && <p className="muted small">Rien à signaler.</p>}
        </Card>
      </div>

      {loads.length === 0 ? (
        <Card>
          <Empty icon="Server" title="Aucun serveur physique renseigné">
            Créez les serveurs physiques ou clusters avec leurs cœurs, leur mémoire et leur stockage, puis rattachez-y les VM (champ « Hébergée sur » de la VM). Les sondes de découverte remontent aussi ces informations.
          </Empty>
        </Card>
      ) : (
        <div className="cap-grid">
          {loads.map((l) => (
            <Card
              key={l.host.id}
              title={
                <button className="link-plain" onClick={() => openEntity(l.host.id)}>
                  <Icon name="Server" size={15} /> {l.host.name}
                </button>
              }
              actions={
                <span className="row gap-s">
                  {l.host.f.ip && <span className="mono muted small">{l.host.f.ip}</span>}
                  <Badge color="#1d4ed8">{l.host.f.kind}</Badge>
                </span>
              }
            >
              <Gauge label="Processeurs (vCPU)" used={l.cpu.used} total={l.cpu.total} note={l.cpu.ratio > 1 ? `${l.cpu.physical} cœurs × ${l.cpu.ratio}` : undefined} />
              <Gauge label="Mémoire" used={l.ram.used} total={l.ram.total} fmt={go} />
              <Gauge label="Stockage" used={l.disk.used} total={l.disk.total} fmt={go} />
              <button className="link small mt-s" onClick={() => setOpen(open === l.host.id ? undefined : l.host.id)}>
                {open === l.host.id ? "Masquer" : "Voir"} les {l.vms.length} VM et leurs solutions
              </button>
              {open === l.host.id && (
                <table className="tbl compact mt-s">
                  <thead>
                    <tr>
                      <th>VM</th>
                      <th>vCPU</th>
                      <th>Mémoire</th>
                      <th>Disque</th>
                      <th>Solutions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {l.vms.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <EntityLink e={v} />
                          {v.f.os && <div className="muted small">{v.f.os}</div>}
                        </td>
                        <td>{v.f.vcpu ?? "?"}</td>
                        <td>{v.f.vramGb !== undefined ? go(v.f.vramGb) : "?"}</td>
                        <td>{v.f.vdiskGb !== undefined ? go(v.f.vdiskGb) : "?"}</td>
                        <td>
                          {appsOn(db, v.id).map((a) => (
                            <div key={a.id}>
                              <EntityLink e={a} />
                            </div>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {l.host.f.warrantyEnd && <div className="muted small mt-s">Garantie jusqu'au {fmtDate(l.host.f.warrantyEnd)}</div>}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
