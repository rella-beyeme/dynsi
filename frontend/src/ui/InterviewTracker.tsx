import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { orgUnits } from "../model/usage";
import { solutionInUnit, unitPath } from "../model/solution";
import { unitLabel } from "../model/org";
import { Btn, Icon } from "./kit";

// =====================================================================
// Point 120 (16 décembre) : le suivi de la collecte structure par structure.
// Pour chaque direction (et les directions rattachées, les cellules de la DSI,
// ou toute structure ajoutée) : son responsable, le rendez-vous, l'entretien
// et le nombre d'outils déjà déclarés. Rangé dans la fiche de la structure
// (champ « interview »), comme le responsable.
// =====================================================================

export interface Interview {
  track?: boolean;
  planned?: boolean;
  date?: string;
  done?: boolean;
  note?: string;
}

/** Structures suivies : les directions, celles rattachées à une autre, les cellules de la DSI, et celles ajoutées à la main */
export function trackedUnits(db: { entities: Record<string, Entity> }): Entity[] {
  return orgUnits(db as any)
    .map((u) => db.entities[u.id])
    .filter((e) => e && (e.f.kind === "Direction" || e.f.sub || e.f.parent === "dir-dsi" || e.f.interview?.track) && !e.f.interview?.untrack);
}

export function interviewSummary(db: { entities: Record<string, Entity> }) {
  const units = trackedUnits(db).filter((e) => e.f.kind === "Direction" || e.f.sub);
  return { total: units.length, done: units.filter((e) => e.f.interview?.done).length, planned: units.filter((e) => e.f.interview?.planned && !e.f.interview?.done).length };
}

export function InterviewTracker() {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const [adding, setAdding] = useState("");
  const units = useMemo(() => trackedUnits(db), [db]);
  const apps = useMemo(() => byType(db, "application").filter((a) => !a.f.allCompany && a.f.status !== "Décommissionnée"), [db]);
  const count = (id: string) => apps.filter((a) => solutionInUnit(db, a, id)).length;
  const set = (e: Entity, patch: Partial<Interview>) => upsert({ ...e, f: { ...e.f, interview: { ...(e.f.interview || {}), ...patch } } }, { silent: true });
  const sum = interviewSummary(db);
  const others = orgUnits(db).filter((u) => !units.some((x) => x.id === u.id));

  return (
    <div className="card stack">
      <div className="row between wrap gap-s">
        <div>
          <h3 style={{ margin: 0 }}>Suivi des entretiens</h3>
          <p className="muted small" style={{ margin: "4px 0 0" }}>
            <b>{sum.done}</b> entretien{sum.done > 1 ? "s" : ""} fait{sum.done > 1 ? "s" : ""} sur {sum.total} directions · <b>{sum.planned}</b> rendez-vous calé{sum.planned > 1 ? "s" : ""}. Le nombre d'outils compte ceux de la structure et de ses équipes, hors outils de toute l'entreprise.
          </p>
        </div>
        <div className="row gap-s">
          <select value={adding} onChange={(e) => setAdding(e.target.value)} title="Suivre aussi un département ou une équipe (ex. Dispatch, C2E)">
            <option value="">Suivre aussi…</option>
            {others.map((u) => (
              <option key={u.id} value={u.id}>
                {"    ".repeat(u.depth)}
                {u.name}
              </option>
            ))}
          </select>
          <Btn small icon="Plus" disabled={!adding} onClick={() => (set(db.entities[adding], { track: true }), setAdding(""), notify("Ajouté au suivi"))}>
            Ajouter
          </Btn>
        </div>
      </div>
      <div className="tbl-wrap">
        <table className="tbl compact interviews">
          <thead>
            <tr>
              <th>Structure</th>
              <th>Responsable</th>
              <th className="num">Outils déclarés</th>
              <th>RDV calé</th>
              <th>Date</th>
              <th>Entretien fait</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {units.map((e) => {
              const iv: Interview = e.f.interview || {};
              const n = count(e.id);
              return (
                <tr key={e.id} className={iv.done ? "done" : ""}>
                  <td>
                    <b>{e.name}</b>
                    {e.f.parent && <div className="muted small">{unitLabel(db.entities, e)} · {unitPath(db, e.f.parent)}</div>}
                  </td>
                  <td>{e.f.manager || <span className="muted">—</span>}</td>
                  <td className="num">{n || <span className="muted">0</span>}</td>
                  <td>
                    <input type="checkbox" aria-label={`Rendez-vous calé avec ${e.name}`} checked={!!iv.planned} onChange={(ev) => set(e, { planned: ev.target.checked })} />
                  </td>
                  <td>
                    <input value={iv.date || ""} placeholder="Ex. 18/12" style={{ width: 130 }} aria-label={`Date du rendez-vous avec ${e.name}`} onChange={(ev) => set(e, { date: ev.target.value || undefined })} />
                  </td>
                  <td>
                    <input type="checkbox" aria-label={`Entretien fait avec ${e.name}`} checked={!!iv.done} onChange={(ev) => set(e, { done: ev.target.checked, planned: ev.target.checked || iv.planned })} />
                  </td>
                  <td>
                    <input value={iv.note || ""} placeholder="Qui voir, ce qui manque…" style={{ width: "100%", minWidth: 160 }} aria-label={`Note sur ${e.name}`} onChange={(ev) => set(e, { note: ev.target.value || undefined })} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        <Icon name="Info" size={13} /> François conseille d'aller voir chaque structure, pas seulement le directeur : ajoutez au suivi un département (Dispatch, C2E, Contrôle de gestion…) à rencontrer à part.
      </p>
    </div>
  );
}
