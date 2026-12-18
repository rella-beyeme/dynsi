import React, { useMemo, useState } from "react";
import { uid, useStore } from "../model/store";
import type { ComplianceStatus, Entity, EntityType } from "../model/types";
import { TYPES } from "../model/schema";
import { Badge, Bar, Btn, Card, EntityLink, Icon, Modal, Stat } from "../ui/kit";

const ST: ComplianceStatus[] = ["Conforme", "Partiel", "Non conforme", "Non évalué", "Non applicable"];
export const ST_COLOR: Record<string, string> = { Conforme: "#018752", Partiel: "#d97706", "Non conforme": "#EF3125", "Non évalué": "#cbd5e1", "Non applicable": "#94a3b8" };

export default function Compliance() {
  const db = useStore((s) => s.db);
  const set = useStore((s) => s.setAssessment);
  /** Les évaluations sont tenues par la DSI ; les autres les consultent */
  const canAssess = useStore((s) => s.isDsi)();
  const [fw, setFw] = useState(db.frameworks[0]?.id);
  const [open, setOpen] = useState<string | null>(db.requirements.some((r) => r.id === "req-nis2-j") ? "req-nis2-j" : null);
  const [adding, setAdding] = useState(false);

  /** Périmètre : pour NIS 2, seules les solutions marquées « Périmètre NIS 2 » sont évaluées. */
  const scope = (types: EntityType[]): Entity[] =>
    Object.values(db.entities)
      .filter((e) => types.includes(e.type) && (e.type !== "application" || fw !== "fw-nis2" || e.f.nis2))
      .filter((e) => e.type !== "actor" || ["Direction", "Société du groupe", "Entité / filiale"].includes(e.f.kind))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));

  const reqs = db.requirements.filter((r) => r.frameworkId === fw);
  const stats = useMemo(
    () =>
      reqs.map((r) => {
        const objs = scope(r.appliesTo);
        const counts: Record<string, number> = Object.fromEntries(ST.map((s) => [s, 0]));
        for (const o of objs) counts[db.assessments.find((a) => a.requirementId === r.id && a.entityId === o.id)?.status || "Non évalué"]++;
        const evaluable = objs.length - counts["Non applicable"];
        const score = evaluable ? Math.round(((counts.Conforme + counts.Partiel * 0.5) / evaluable) * 100) : 0;
        return { r, objs, counts, score, evaluated: evaluable - counts["Non évalué"], evaluable };
      }),
    [db, fw]
  );
  const tot = stats.reduce((a, s) => ({ ev: a.ev + s.evaluated, all: a.all + s.evaluable, c: a.c + s.counts.Conforme + s.counts.Partiel * 0.5, nc: a.nc + s.counts["Non conforme"] }), { ev: 0, all: 0, c: 0, nc: 0 });

  const exportCsv = () => {
    const lines = ["Exigence;Intitulé;Objet;Type;Statut;Preuve;Date;Évaluateur"];
    for (const s of stats)
      for (const o of s.objs) {
        const a = db.assessments.find((x) => x.requirementId === s.r.id && x.entityId === o.id);
        lines.push([s.r.ref, s.r.title, o.name, TYPES[o.type].label, a?.status || "Non évalué", a?.evidence || "", a?.assessedAt || "", a?.assessedBy || ""].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"));
      }
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "rapport-conformite.csv";
    a.click();
  };

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Conformité</h1>
          <p className="muted">Les exigences s'appliquent aux objets de la cartographie : une preuve saisie une fois couvre l'objet, et l'écart apparaît dans sa fiche.</p>
        </div>
        <div className="row gap-s">
          <select value={fw} onChange={(e) => setFw(e.target.value)}>
            {db.frameworks.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          {canAssess && db.frameworks.find((f) => f.id === fw)?.editable && (
            <Btn icon="Plus" onClick={() => setAdding(true)}>
              Exigence
            </Btn>
          )}
          <Btn icon="Download" onClick={exportCsv}>
            Rapport
          </Btn>
        </div>
      </div>
      <div className="stats">
        <Stat label="Taux de conformité" value={`${tot.ev ? Math.round((tot.c / tot.ev) * 100) : 0} %`} sub="sur les évaluations réalisées" icon="ShieldCheck" tone="#018752" />
        <Stat label="Couverture d'évaluation" value={`${tot.all ? Math.round((tot.ev / tot.all) * 100) : 0} %`} sub={`${tot.ev} / ${tot.all} couples exigence × objet`} icon="ListChecks" />
        <Stat label="Non-conformités" value={tot.nc} sub="à intégrer au plan d'action" icon="CircleAlert" tone="#EF3125" />
        <Stat label="Applications dans le périmètre" value={Object.values(db.entities).filter((e) => e.type === "application" && e.f.nis2).length} sub="champ « Périmètre NIS 2 »" icon="AppWindow" />
      </div>
      {fw === "fw-nis2" && (
        <div className="callout">
          <Icon name="Info" />
          <div className="small">
            Référentiel structuré selon l'article 21 §2 de la directive (UE) 2022/2555. Le référentiel national de l'ANSSI (ReCyF) peut être chargé comme référentiel supplémentaire dès sa version définitive ; les évaluations existantes restent rattachées aux objets.
          </div>
        </div>
      )}
      <Deadlines />
      <Card pad={false}>
        <ul className="reqs">
          {stats.map((s) => (
            <li key={s.r.id} className={open === s.r.id ? "open" : ""}>
              <button className="req-row" onClick={() => setOpen(open === s.r.id ? null : s.r.id)}>
                <span className="mono small muted" style={{ width: 118, flex: "none" }}>
                  {s.r.ref}
                </span>
                <span className="grow">{s.r.title}</span>
                <span className="stackbar" title={ST.map((x) => `${x} : ${s.counts[x]}`).join(" · ")}>
                  {ST.map((x) => (s.counts[x] ? <span key={x} style={{ flex: s.counts[x], background: ST_COLOR[x] }} /> : null))}
                </span>
                <b className="small" style={{ width: 44, textAlign: "right" }}>
                  {s.evaluated ? `${s.score}%` : "—"}
                </b>
                <Icon name={open === s.r.id ? "ChevronUp" : "ChevronDown"} size={16} />
              </button>
              {open === s.r.id && (
                <div className="req-body">
                  <table className="tbl compact">
                    <thead>
                      <tr>
                        <th>Objet</th>
                        <th style={{ width: 150 }}>Statut</th>
                        <th>Preuve / commentaire</th>
                        <th style={{ width: 120 }}>Évalué</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.objs.map((o) => {
                        const a = db.assessments.find((x) => x.requirementId === s.r.id && x.entityId === o.id);
                        return (
                          <tr key={o.id}>
                            <td>
                              <EntityLink e={o} />
                              <div className="muted small">{TYPES[o.type].label}</div>
                            </td>
                            <td>
                              <select disabled={!canAssess} value={a?.status || "Non évalué"} style={{ color: ST_COLOR[a?.status || "Non évalué"] === "#cbd5e1" ? "#64748b" : ST_COLOR[a?.status || "Non évalué"], fontWeight: 600 }} onChange={(e) => set({ requirementId: s.r.id, entityId: o.id, status: e.target.value as ComplianceStatus, evidence: a?.evidence })}>
                                {ST.map((x) => (
                                  <option key={x}>{x}</option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <input key={a?.evidence} readOnly={!canAssess} defaultValue={a?.evidence || ""} placeholder="Lien vers la preuve, rapport, ticket…" onBlur={(e) => e.target.value !== (a?.evidence || "") && set({ requirementId: s.r.id, entityId: o.id, status: a?.status || "Non évalué", evidence: e.target.value })} />
                            </td>
                            <td className="muted small">{a?.assessedAt ? `${new Date(a.assessedAt).toLocaleDateString("fr-FR")} · ${a.assessedBy}` : "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!s.objs.length && <p className="muted pad-s">Aucun objet dans le périmètre de cette exigence.</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <div className="row gap-m small muted">
        {ST.map((x) => (
          <span key={x} className="row gap-xs">
            <span className="dot" style={{ background: ST_COLOR[x] }} />
            {x}
          </span>
        ))}
      </div>
      {adding && <AddReq fw={fw} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddReq({ fw, onClose }: { fw: string; onClose: () => void }) {
  const db = useStore((s) => s.db);
  const [ref, setRef] = useState(`INT-${String(db.requirements.filter((r) => r.frameworkId === fw).length + 1).padStart(2, "0")}`);
  const [title, setTitle] = useState("");
  const [types, setTypes] = useState<EntityType[]>(["application"]);
  const save = () => {
    if (!title.trim()) return;
    useStore.getState().addRequirement({ id: uid("req"), frameworkId: fw, ref, title, appliesTo: types });
    onClose();
  };
  return (
    <Modal
      title="Nouvelle exigence"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" onClick={save} disabled={!title.trim()}>
            Ajouter
          </Btn>
        </>
      }
    >
      <div className="stack">
        <label>
          Référence
          <input value={ref} onChange={(e) => setRef(e.target.value)} />
        </label>
        <label>
          Intitulé
          <textarea rows={2} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div>
          <div className="group-t">S'applique à</div>
          <div className="row wrap gap-s">
            {(Object.keys(TYPES) as EntityType[]).map((t) => (
              <button key={t} className={`chip ${types.includes(t) ? "on" : ""}`} onClick={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])}>
                {TYPES[t].label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export { Badge, Bar };

/** Point 105 : échéances réglementaires déclarées sur les fiches (ex. dépôt des comptes avant le 1er septembre) */
function Deadlines() {
  const db = useStore((s) => s.db);
  const rows = useMemo(() => Object.values(db.entities).filter((e) => e.type === "application" && e.f.status !== "Décommissionnée" && String(e.f.regulatoryDeadline || "").trim()).sort((a, b) => a.name.localeCompare(b.name, "fr")), [db.entities]);
  if (!rows.length) return null;
  return (
    <Card title={<>Échéances réglementaires <Badge color="#0e7490">{rows.length}</Badge></>} className="mb">
      <table className="tbl">
        <thead>
          <tr>
            <th>Solution</th>
            <th>Échéance</th>
            <th>Obligation</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}>
              <td><EntityLink e={e} /></td>
              <td>{e.f.regulatoryDeadline}</td>
              <td className="muted small">{e.f.regulatory || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
