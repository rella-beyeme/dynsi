import React, { useMemo, useState } from "react";
import { useStore } from "../model/store";
import type { Entity } from "../model/types";
import { SOLUTION_TYPES, TYPES } from "../model/schema";
import { directions, indirectReason, usageIndex } from "../model/usage";
import { directionOf, isPending } from "../model/solution";
import { Badge, Btn, EntityPicker, Hint, Icon, Tabs, openEntity } from "../ui/kit";
import { go } from "../ui/nav";

// =====================================================================
// Qui utilise quoi ? — l'écran de l'atelier de recensement.
// Vue d'ensemble : directions × solutions (direct, propriétaire, indirect).
// Par direction : la fiche à remplir et à faire valider avec la direction.
// =====================================================================

const SHORT: Record<string, string> = {
  "Direction générale": "Dir. générale",
  "Dyneff Espagne": "Espagne",
  "Commerce – Détail": "Détail",
  "Retail – Stations-service": "Retail",
  "Filiales de détail": "Filiales détail",
  "Filiales CVC": "Filiales CVC",
  "Services Support": "Support",
  "Business Development": "Business dev.",
  "Technique HSSE – RSE": "Technique HSSE",
  "Direction financière": "Finance",
};

export default function Usage({ params }: { params: Record<string, string> }) {
  const db = useStore((s) => s.db);
  const tab: "matrix" | "dir" = params.view === "dir" || params.dir ? "dir" : "matrix";
  const dirs = useMemo(() => directions(db), [db]);
  const idx = useMemo(() => usageIndex(db), [db]);
  const dir = params.dir && db.entities[params.dir] ? params.dir : undefined;

  return (
    <div className="page usage">
      <div className="page-h no-print">
        <div>
          <h1>Qui utilise quoi ?</h1>
          <p className="muted">Les outils de chaque direction, y compris ceux dont elle dépend sans les utiliser elle-même.</p>
        </div>
      </div>
      <div className="no-print">
        <Tabs
          value={tab}
          onChange={(t) => go("usages", t === "dir" ? { view: "dir" } : {})}
          items={[
            { id: "matrix", label: "Vue d'ensemble" },
            { id: "dir", label: "Fiche par direction" },
          ]}
        />
      </div>
      {tab === "matrix" ? <Matrix dirs={dirs} idx={idx} onDir={(d) => go("usages", { view: "dir", dir: d })} /> : <DirectionSheet dirs={dirs} idx={idx} dir={dir} />}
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

function Matrix({ dirs, idx, onDir }: { dirs: Entity[]; idx: ReturnType<typeof usageIndex>; onDir: (d: string) => void }) {
  const db = useStore((s) => s.db);
  const canEdit = useStore((s) => s.canEdit);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const [q, setQ] = useState("");
  const [hideTodo, setHideTodo] = useState(false);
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
        <label className="switch">
          <input type="checkbox" checked={hideTodo} onChange={(e) => setHideTodo(e.target.checked)} />
          <span />
          Masquer les fonctions « à identifier »
        </label>
        <span className="grow" />
        <Legend />
      </div>
      <p className="muted small no-print">Cliquez sur une case vide pour indiquer qu'une direction utilise l'outil ; recliquez pour l'enlever. Cliquez sur le nom d'une direction pour ouvrir sa fiche.</p>
      <div className="u-wrap">
        <table className="u-matrix">
          <thead>
            <tr>
              <th className="u-sol">Solution</th>
              {dirs.map((d) => (
                <th key={d.id} className="u-dir">
                  <button onClick={() => onDir(d.id)} title={`Fiche ${d.name}`}>
                    <span>{SHORT[d.name] || d.name}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const direct = idx.direct.get(s.id)!;
              const ind = idx.indirect.get(s.id)!;
              return (
                <tr key={s.id}>
                  <td className="u-sol">
                    <button className="link-plain" onClick={() => openEntity(s.id)}>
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
                      <td key={d.id} className="u-td">
                        <button className={`u-cell ${du ? (du.owner ? "own" : "use") : via ? "ind" : "none"}`} title={title} onClick={() => toggle(s, d)}>
                          {du ? (du.owner ? "★" : "●") : via ? "○" : ""}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const QUESTIONS = [
  "Quels outils utilisez-vous tous les jours ? Et une fois par mois, par an (clôture, inventaire, déclarations) ?",
  "Y a-t-il des fichiers Excel ou Access dont vous ne pourriez pas vous passer ? Qui les tient à jour ?",
  "Payez-vous vous-mêmes certains outils (carte bancaire, note de frais, budget du service) ?",
  "Si cet outil s'arrête demain, que se passe-t-il ? Combien de temps pouvez-vous tenir ?",
  "D'où viennent les données que vous utilisez ? À qui envoyez-vous les vôtres ?",
  "Un outil vous permet-il de respecter une obligation (réglementaire, contrôle, sécurité) ?",
];

function DirectionSheet({ dirs, idx, dir }: { dirs: Entity[]; idx: ReturnType<typeof usageIndex>; dir?: string }) {
  const db = useStore((s) => s.db);
  const canEdit = useStore((s) => s.canEdit);
  const canWrite = useStore((s) => s.canWrite);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const [scope, setScope] = useState<string>("");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState("");
  const d = dir ? db.entities[dir] : undefined;
  const teams = useMemo(() => (d ? Object.values(db.entities).filter((e) => e.type === "actor" && e.f.parent === d.id).sort((a, b) => a.name.localeCompare(b.name, "fr")) : []), [db, d]);

  if (!d)
    return (
      <div className="card">
        <h3>Choisissez la direction rencontrée</h3>
        <div className="u-dirs">
          {dirs.map((x) => {
            const n = idx.solutions.filter((s) => idx.direct.get(s.id)?.has(x.id)).length;
            return (
              <button key={x.id} onClick={() => go("usages", { view: "dir", dir: x.id })}>
                <b>{x.name}</b>
                <span className="muted small">{n ? `${n} outil${n > 1 ? "s" : ""} recensé${n > 1 ? "s" : ""}` : "rien de recensé"}</span>
              </button>
            );
          })}
        </div>
      </div>
    );

  const used = idx.solutions.filter((s) => idx.direct.get(s.id)?.has(d.id));
  const indirect = idx.solutions.filter((s) => idx.indirect.get(s.id)?.has(d.id));
  const target = scope || d.id;

  const addExisting = (id?: string) => {
    const s = id ? db.entities[id] : undefined;
    if (!s) return;
    if (!canEdit(s)) return notify("Vous ne pouvez pas modifier cette fiche", "err");
    const users: string[] = s.f.userServices || [];
    if (users.includes(target)) return notify("Déjà indiqué", "warn");
    upsert({ ...s, f: { ...s.f, userServices: [...users, target] } });
    notify(`${s.name} ajouté`);
  };
  const create = () => {
    const name = newName.trim();
    if (!name) return;
    if (Object.values(db.entities).some((e) => e.type === "application" && e.name.toLowerCase() === name.toLowerCase())) return notify("Une solution porte déjà ce nom : ajoutez-la avec la recherche", "err");
    upsert({ type: "application", name, f: { solutionType: newType || undefined, ownerService: target, userServices: [target], status: "En production" } });
    setNewName("");
    setNewType("");
    notify(`${name} créé : complétez la fiche plus tard`);
  };
  const removeUse = (s: Entity) => {
    if (!canEdit(s)) return notify("Vous ne pouvez pas modifier cette fiche", "err");
    const mine = (s.f.userServices || []).filter((u: string) => u === d.id || teams.some((t) => t.id === u));
    if (!mine.length) return notify("Cette direction est propriétaire : changez le propriétaire dans la fiche", "warn");
    upsert({ ...s, f: { ...s.f, userServices: (s.f.userServices || []).filter((u: string) => !mine.includes(u)) } });
    notify(`${s.name} retiré pour ${d.name}`, "warn");
  };

  return (
    <div className="sheet">
      <div className="row gap-s no-print sheet-bar">
        <button className="link" onClick={() => go("usages", { view: "dir" })}>
          ← Autre direction
        </button>
        <span className="grow" />
        <Btn icon="Printer" onClick={() => {
          try {
            window.print();
          } catch {
            notify("Impression indisponible ici : utilisez Ctrl+P", "warn");
          }
        }}>
          Imprimer la fiche
        </Btn>
      </div>

      <div className="card">
        <div className="sheet-h">
          <img src="logo.png" alt="" className="print-only" />
          <div>
            <h2>
              {d.name} <span className="muted">— outils utilisés</span>
            </h2>
            <p className="muted small">
              Recensement DynSI · {new Date().toLocaleDateString("fr-FR")} · {teams.length} équipe{teams.length > 1 ? "s" : ""} : {teams.map((t) => t.name).join(", ") || "—"}
            </p>
          </div>
        </div>

        <h3>
          Outils utilisés <Badge color="#475569">{used.length}</Badge>
        </h3>
        {used.length === 0 ? (
          <p className="muted">Rien de recensé pour l'instant.</p>
        ) : (
          <table className="tbl sheet-tbl">
            <thead>
              <tr>
                <th>Outil</th>
                <th>Type</th>
                <th>Qui l'utilise</th>
                <th>Criticité</th>
                <th>Dépendance</th>
                <th>Fiche</th>
                <th className="no-print" />
              </tr>
            </thead>
            <tbody>
              {used.map((s) => {
                const du = idx.direct.get(s.id)!.get(d.id)!;
                return (
                  <tr key={s.id}>
                    <td>
                      <button className="link-plain" onClick={() => openEntity(s.id)}>
                        <b>{s.name}</b>
                      </button>
                      {s.f.businessPurpose && <div className="muted small">{s.f.businessPurpose}</div>}
                    </td>
                    <td className="small">{s.f.solutionType || <span className="todo">à préciser</span>}</td>
                    <td className="small">
                      {du.owner && <Badge color="#EF3125">propriétaire</Badge>} {du.actors.map((a) => (a === d.id ? "Toute la direction" : db.entities[a]?.name)).join(", ")}
                    </td>
                    <td className="small">{s.f.criticality || <span className="todo">?</span>}</td>
                    <td className="small">{s.f.dependency || <span className="todo">?</span>}</td>
                    <td className="small">{isPending(s) ? <Badge color="#b45309">à confirmer</Badge> : <Badge color="#018752">validée</Badge>}</td>
                    <td className="no-print">
                      <button className="icon-btn sm" title="Cette direction ne l'utilise pas" onClick={() => removeUse(s)}>
                        <Icon name="X" size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {canWrite("application") && (
          <div className="sheet-add no-print">
            <div className="group-t">Ajouter un outil cité par la direction</div>
            <div className="row gap-s wrap">
              <select value={scope} onChange={(e) => setScope(e.target.value)} title="Qui l'utilise">
                <option value="">Toute la direction</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <div style={{ minWidth: 280, flex: 1 }}>
                <EntityPicker value={undefined} onChange={addExisting} types={["application"]} placeholder="Outil déjà dans le référentiel…" exclude={used.map((s) => s.id)} />
              </div>
            </div>
            <div className="row gap-s wrap mt-s">
              <input placeholder="… ou un nouvel outil : son nom" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} style={{ flex: 1, minWidth: 240 }} />
              <select value={newType} onChange={(e) => setNewType(e.target.value)}>
                <option value="">Type (facultatif)</option>
                {SOLUTION_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <Btn kind="primary" icon="Plus" onClick={create} disabled={!newName.trim()}>
                Créer
              </Btn>
              <Hint text="Créé avec la direction (ou l'équipe choisie) comme propriétaire et utilisatrice. Complétez la fiche plus tard : coût, dépendance, contrat…" />
            </div>
          </div>
        )}

        <h3 className="mt-m">
          Outils dont la direction dépend sans les utiliser <Badge color="#d97706">{indirect.length}</Badge>
        </h3>
        {indirect.length === 0 ? (
          <p className="muted small">Aucune dépendance indirecte connue : elles apparaissent quand les flux et dépendances entre outils sont renseignés.</p>
        ) : (
          <table className="tbl sheet-tbl ind">
            <thead>
              <tr>
                <th>Outil</th>
                <th>Pourquoi la direction est touchée s'il s'arrête</th>
              </tr>
            </thead>
            <tbody>
              {indirect.map((s) => (
                <tr key={s.id}>
                  <td>
                    <button className="link-plain" onClick={() => openEntity(s.id)}>
                      <b>{s.name}</b>
                    </button>
                  </td>
                  <td className="small">{indirectReason(db, s.id, idx.indirect.get(s.id)!.get(d.id)!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h3 className="mt-m">Questions pour l'entretien</h3>
        <ol className="sheet-q">
          {QUESTIONS.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ol>
        <div className="print-only sheet-notes">
          <div className="group-t">Autres outils cités (à saisir dans DynSI)</div>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="line" />
          ))}
        </div>
      </div>
    </div>
  );
}
