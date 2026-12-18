import React, { useMemo, useState } from "react";
import { useStore } from "../model/store";
import type { Entity } from "../model/types";
import { directions, indirectReason, usageIndex } from "../model/usage";
import { isPending } from "../model/solution";
import { openEntity } from "../ui/kit";
import { NON_SIEGE } from "../model/fields";

// =====================================================================
// Qui utilise quoi ? — l'écran de l'atelier de recensement.
// Vue d'ensemble : directions × solutions (direct, propriétaire, indirect).
// (La fiche par direction a été retirée le 17 décembre, à la demande de la cellule MP.)
// =====================================================================


export default function Usage({ params }: { params: Record<string, string> }) {
  const db = useStore((s) => s.db);
  const dirs = useMemo(() => directions(db), [db]);
  const idx = useMemo(() => usageIndex(db), [db]);

  return (
    <div className="page usage">
      <div className="page-h no-print">
        <div>
          <h1>Qui utilise quoi ?</h1>
          <p className="muted">Les outils de chaque direction, y compris ceux dont elle dépend sans les utiliser elle-même.</p>
        </div>
      </div>
      <Matrix dirs={dirs} idx={idx} />
    </div>
  );
}

function Legend() {
  return (
    <div className="u-legend">
      <span>
        <i className="u-cell own">★</i> propriétaire
      </span>
      <span>
        <i className="u-cell use">●</i> utilise directement
      </span>
      <span>
        <i className="u-cell ind">○</i> en dépend sans l'utiliser (si l'outil s'arrête, la direction est touchée)
      </span>
    </div>
  );
}

function Matrix({ dirs: allDirs, idx }: { dirs: Entity[]; idx: ReturnType<typeof usageIndex> }) {
  // Colonnes : toutes les directions, Dyneff siège (sans les filiales) ou seulement les filiales et l'international
  const [cols, setCols] = useState<"" | "siege" | "filiales">("");
  const dirs = cols === "siege" ? allDirs.filter((d) => !NON_SIEGE.includes(d.name)) : cols === "filiales" ? allDirs.filter((d) => NON_SIEGE.includes(d.name)) : allDirs;
  const db = useStore((s) => s.db);
  const canEdit = useStore((s) => s.canEdit);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const [q, setQ] = useState("");
  const [hideTodo, setHideTodo] = useState(false);
  // Colonne survolée : la colonne s'éclaire comme la ligne (maquette A validée le 17 décembre)
  const [hc, setHc] = useState<string | undefined>();
  const nq = q.trim().toLowerCase();
  const rows = idx.solutions.filter((s) => (!nq || s.name.toLowerCase().includes(nq)) && (!hideTodo || !/à identifier/.test(s.name)));

  const toggle = (s: Entity, d: Entity) => {
    const du = idx.direct.get(s.id)?.get(d.id);
    if (!canEdit(s)) return notify("Vous ne pouvez pas modifier cette fiche", "err");
    const users: string[] = s.f.userServices || [];
    if (!du) {
      upsert({ ...s, f: { ...s.f, userServices: [...users, d.id] } });
      notify(`${d.name} utilise ${s.name}`);
    } else if (!du.owner && du.actors.length === 1 && du.actors[0] === d.id) {
      upsert({ ...s, f: { ...s.f, userServices: users.filter((u) => u !== d.id) } });
      notify(`${d.name} retirée des utilisateurs de ${s.name}`, "warn");
    } else {
      openEntity(s.id);
    }
  };

  return (
    <div className="card">
      <div className="row gap-s wrap u-tools no-print">
        <input placeholder="Filtrer les solutions…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} />
        <select value={cols} onChange={(e) => setCols(e.target.value as any)} title="Directions affichées en colonnes">
          <option value="">Toutes les directions</option>
          <option value="siege">Dyneff siège (sans les filiales)</option>
          <option value="filiales">Filiales et international</option>
        </select>
        <label className="switch">
          <input type="checkbox" checked={hideTodo} onChange={(e) => setHideTodo(e.target.checked)} />
          <span />
          Masquer les fonctions « à identifier »
        </label>
        <span className="grow" />
        <Legend />
      </div>
      <p className="muted small no-print">Cliquez sur une case vide pour indiquer qu'une direction utilise l'outil ; recliquez pour l'enlever.</p>
      <div className="u-wrap">
        <table className="u-matrix" style={{ minWidth: 250 + 76 + dirs.length * 54 }} onMouseLeave={() => setHc(undefined)}>
          <colgroup>
            <col style={{ width: 250 }} />
            {dirs.map((d) => (
              <col key={d.id} />
            ))}
            <col style={{ width: 76 }} />
          </colgroup>
          <thead>
            <tr>
              <th className="u-sol">Solution</th>
              {dirs.map((d) => (
                <th key={d.id} className={`u-dir ${hc === d.id ? "hc" : ""}`}>
                  <span title={d.name}>{d.name}</span>
                </th>
              ))}
              <th className="u-count" title="Nombre de directions concernées par l'outil">Directions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const direct = idx.direct.get(s.id)!;
              const ind = idx.indirect.get(s.id)!;
              const count = dirs.filter((d) => direct.get(d.id) || ind.get(d.id)).length;
              return (
                <tr key={s.id}>
                  <td className="u-sol">
                    <button className={`link-plain u-name ${isPending(s) ? "pend" : ""}`} title={s.name} onClick={() => openEntity(s.id)}>
                      {s.name}
                    </button>
                    {isPending(s) && <span className="u-pend" title="Fiche à confirmer">à confirmer</span>}
                  </td>
                  {dirs.map((d) => {
                    const du = direct.get(d.id);
                    const via = ind.get(d.id);
                    const teams = du?.actors.filter((a) => a !== d.id).map((a) => db.entities[a]?.name);
                    const title = du
                      ? `${d.name} ${du.owner ? "est propriétaire de" : "utilise"} ${s.name}${teams?.length ? ` (${teams.join(", ")})` : ""}`
                      : via
                        ? indirectReason(db, s.id, via) + ` ${d.name} utilise ${db.entities[via]?.name}.`
                        : `Cliquer : ${d.name} utilise ${s.name}`;
                    return (
                      <td key={d.id} className={`u-td ${hc === d.id ? "hc" : ""}`} onMouseEnter={() => setHc(d.id)}>
                        <button className={`u-cell ${du ? (du.owner ? "own" : "use") : via ? "ind" : "none"}`} title={title} onClick={() => toggle(s, d)}>
                          {du ? (du.owner ? "★" : "●") : via ? "○" : ""}
                        </button>
                      </td>
                    );
                  })}
                  <td className="u-count" onMouseEnter={() => setHc(undefined)}>{count || "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
