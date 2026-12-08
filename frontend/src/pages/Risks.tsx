import React, { useState } from "react";
import { byType, useStore } from "../model/store";
import { riskScore } from "../model/schema";
import { Badge, Bar, Btn, Card, EntityLink, openEntity } from "../ui/kit";

const cellColor = (l: number, i: number) => {
  const s = l * i;
  return s >= 12 ? "#EF3125" : s >= 8 ? "#ef6c45" : s >= 4 ? "#f5b544" : "#9fd3a6";
};

export default function Risks() {
  const db = useStore((s) => s.db);
  const canAdd = useStore((s) => s.canWrite)("risk");
  const risks = byType(db, "risk").sort((a, b) => riskScore(b.f) - riskScore(a.f));
  const [cell, setCell] = useState<[number, number] | null>(null);
  const shown = cell ? risks.filter((r) => Number(r.f.likelihood) === cell[0] && Number(r.f.impact) === cell[1]) : risks;
  const progress = (t?: string) => {
    const lines = (t || "").split("\n").filter((l) => l.trim());
    return { done: lines.filter((l) => /^\[x\]/i.test(l.trim())).length, total: lines.length };
  };
  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Risques</h1>
          <p className="muted">Registre des risques porté par les objets cartographiés : un risque sur un serveur se propage, via l'analyse d'impact, aux activités métier qu'il soutient.</p>
        </div>
        {canAdd && (
          <Btn kind="primary" icon="Plus" onClick={() => (window as any).__create("risk", { likelihood: 2, impact: 2, treatment: "Réduire" })}>
            Risque
          </Btn>
        )}
      </div>
      <div className="grid-risk">
        <Card title="Matrice gravité × vraisemblance">
          <div className="heat">
            <div className="heat-y">Gravité</div>
            <div className="heat-grid">
              {[4, 3, 2, 1].map((i) =>
                [1, 2, 3, 4].map((l) => {
                  const n = risks.filter((r) => Number(r.f.likelihood) === l && Number(r.f.impact) === i).length;
                  const on = cell && cell[0] === l && cell[1] === i;
                  return (
                    <button key={`${l}-${i}`} className={`heat-c ${on ? "on" : ""}`} style={{ background: cellColor(l, i) + (n ? "" : "55") }} onClick={() => setCell(on ? null : [l, i])}>
                      {n || ""}
                    </button>
                  );
                })
              )}
            </div>
            <div className="heat-x">Vraisemblance →</div>
          </div>
          {cell && (
            <Btn small kind="ghost" onClick={() => setCell(null)}>
              Retirer le filtre
            </Btn>
          )}
        </Card>
        <Card title={`Registre (${shown.length})`} pad={false}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Risque</th>
                <th>Actifs concernés</th>
                <th>Score</th>
                <th>Traitement</th>
                <th>Mesures</th>
                <th>Résiduel</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const p = progress(r.f.controls);
                return (
                  <tr key={r.id} className="clickable" onClick={() => openEntity(r.id)}>
                    <td className="cell-name">{r.name}</td>
                    <td>
                      <div className="row wrap gap-xs">
                        {(r.f.targets || []).slice(0, 3).map((t: string) => (
                          <EntityLink key={t} e={db.entities[t]} />
                        ))}
                        {(r.f.targets || []).length > 3 && <span className="muted small">+{r.f.targets.length - 3}</span>}
                      </div>
                    </td>
                    <td>
                      <Badge color={cellColor(r.f.likelihood, r.f.impact)}>{riskScore(r.f)}</Badge>
                    </td>
                    <td>{r.f.treatment}</td>
                    <td style={{ minWidth: 110 }}>
                      <div className="row gap-s">
                        <Bar value={p.total ? (p.done / p.total) * 100 : 0} color="#018752" />
                        <span className="small muted">
                          {p.done}/{p.total}
                        </span>
                      </div>
                    </td>
                    <td>
                      <Badge color={r.f.residual === "Critique" || r.f.residual === "Élevé" ? "#EF3125" : r.f.residual === "Modéré" ? "#d97706" : "#018752"}>{r.f.residual || "—"}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
