import React, { useMemo, useState } from "react";
import { byType, useStore } from "../../model/store";
import type { Entity } from "../../model/types";
import { api } from "../../api";
import { solutionInUnit } from "../../model/solution";
import { slug } from "../../model/org";
import { Badge, Btn, EntityPicker, Icon, Modal } from "../../ui/kit";
import { OrgSelect, type AdminUser } from "./AccessEditor";

// =====================================================================
// Directions et départements (point 17, maquette 4) : l'arbre à deux
// niveaux de la liste validée le 8 décembre. On ajoute, renomme, déplace,
// archive ou supprime ; avant de supprimer, les fiches et les personnes
// rattachées sont déplacées vers l'élément choisi.
// =====================================================================

const isUnit = (e: Entity) => e.type === "actor" && ["Direction", "Département", "Équipe"].includes(e.f.kind);

export function OrgTree({ users, reload }: { users: AdminUser[]; reload: () => void }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const bootstrap = useStore((s) => s.bootstrap);
  const [sel, setSel] = useState<string>();
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [del, setDel] = useState<Entity | null>(null);
  const [rename, setRename] = useState("");
  const units = useMemo(() => Object.values(db.entities).filter(isUnit), [db]);
  const dirs = units.filter((u) => u.f.kind === "Direction" && !u.f.parent).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const kids = (id: string) => units.filter((u) => u.f.parent === id).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const apps = byType(db, "application");
  const fiches = (id: string) => apps.filter((a) => !a.f.allCompany && solutionInUnit(db, a, id)).length;
  const people = (id: string) => users.filter((u) => u.active && (u.org_unit === id || kids(id).some((k) => k.id === u.org_unit))).length;
  const nq = q.trim().toLowerCase();
  const match = (e: Entity) => !nq || e.name.toLowerCase().includes(nq) || kids(e.id).some((k) => k.name.toLowerCase().includes(nq));
  const cur = sel ? db.entities[sel] : undefined;

  const addDirection = () => {
    const name = window.prompt("Nom de la nouvelle direction");
    if (!name?.trim()) return;
    const e = upsert({ id: `dir-${slug(name)}`, type: "actor", name: name.trim(), f: { kind: "Direction" } });
    setSel(e.id);
    notify(`Direction « ${e.name} » ajoutée`);
  };
  const addDept = (dir: Entity) => {
    const name = window.prompt(`Nom du nouveau département de ${dir.name}`);
    if (!name?.trim()) return;
    const e = upsert({ id: `org-${slug(name)}-${slug(dir.name).slice(0, 12)}`, type: "actor", name: name.trim(), f: { kind: "Département", parent: dir.id } });
    setSel(e.id);
    notify(`Département « ${e.name} » ajouté à ${dir.name}`);
  };
  const save = (e: Entity, patch: Partial<Entity>) => upsert({ ...e, ...patch, f: { ...e.f, ...(patch.f || {}) } });

  const node = (e: Entity, depth: number) => (
    <button key={e.id} type="button" className={`org-n ${sel === e.id ? "on" : ""} ${e.f.archived ? "archived" : ""}`} style={{ paddingLeft: 12 + depth * 24 }} onClick={() => (setSel(e.id), setRename(e.name))}>
      {depth === 0 && <Icon name="Building" size={15} />}
      <span className={depth === 0 ? "b" : ""}>{e.name}</span>
      <span className="org-tag">{e.f.kind === "Direction" ? "Direction" : "Département"}</span>
      <span className="grow" />
      <span className="muted small">
        {fiches(e.id)} fiche{fiches(e.id) > 1 ? "s" : ""} · {people(e.id)} pers.
      </span>
    </button>
  );

  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Directions et départements</h2>
          <p className="muted">L'organisation sert partout : rattacher une solution, filtrer le Référentiel et la capacité, rattacher une personne. Liste validée le 8 décembre, d'après l'organigramme de novembre 2026.</p>
        </div>
        <Btn kind="primary" icon="Plus" onClick={addDirection}>
          Ajouter une direction
        </Btn>
      </div>
      <div className="org-grid">
        <div className="card pad-s">
          <div className="row gap-s mb-s">
            <input placeholder="Filtrer…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
            <label className="row gap-xs small muted">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> archivés
            </label>
          </div>
          {dirs
            .filter((d) => (showArchived || !d.f.archived) && match(d))
            .map((d) => (
              <div key={d.id}>
                {node(d, 0)}
                {kids(d.id)
                  .filter((k) => (showArchived || !k.f.archived) && (!nq || k.name.toLowerCase().includes(nq) || d.name.toLowerCase().includes(nq)))
                  .map((k) => node(k, 1))}
              </div>
            ))}
        </div>
        <div className="stack">
          {!cur ? (
            <div className="card muted">Choisissez une direction ou un département pour le renommer, le déplacer, lui ajouter un département, l'archiver ou le supprimer.</div>
          ) : (
            <div className="card">
              <div className="row gap-s mb-s">
                <h3 className="grow" style={{ margin: 0 }}>
                  {cur.name}
                </h3>
                <Badge color="#018752">{cur.f.kind === "Direction" ? "Direction" : "Département"}</Badge>
                {cur.f.archived && <Badge color="#94a3b8">archivé</Badge>}
              </div>
              <div className="form-grid">
                <label className="span2">
                  <span className="lbl">Nom</span>
                  <div className="row gap-s">
                    <input value={rename} onChange={(e) => setRename(e.target.value)} />
                    <Btn small disabled={!rename.trim() || rename.trim() === cur.name} onClick={() => (save(cur, { name: rename.trim() }), notify("Renommé (journalisé)"))}>
                      Renommer
                    </Btn>
                  </div>
                </label>
                {cur.f.kind === "Direction" ? (
                  <label>
                    <span className="lbl">Société du groupe</span>
                    <EntityPicker value={cur.f.company} types={["actor"]} kinds={["Société du groupe"]} onChange={(v) => save(cur, { f: { company: v } })} />
                  </label>
                ) : (
                  <label>
                    <span className="lbl">Rattaché à</span>
                    <select value={cur.f.parent || ""} onChange={(e) => (save(cur, { f: { parent: e.target.value } }), notify("Département déplacé"))}>
                      {dirs.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  <span className="lbl">Responsable</span>
                  <input value={cur.f.manager || ""} placeholder="Prénom Nom" onChange={(e) => save(cur, { f: { manager: e.target.value || undefined } })} />
                </label>
              </div>
              <p className="small mt">
                <b>{fiches(cur.id)}</b> solution(s) et <b>{people(cur.id)}</b> personne(s) rattachée(s)
                {cur.f.kind === "Direction" ? ", départements compris" : ""}.
              </p>
              <div className="row wrap gap-s mt-s">
                {cur.f.kind === "Direction" && (
                  <Btn small icon="Plus" onClick={() => addDept(cur)}>
                    Ajouter un département
                  </Btn>
                )}
                <Btn small icon={cur.f.archived ? "RotateCcw" : "Inbox"} onClick={() => (save(cur, { f: { archived: cur.f.archived ? undefined : true } }), notify(cur.f.archived ? "Remis dans les listes" : "Archivé : retiré des listes, l'historique est gardé"))}>
                  {cur.f.archived ? "Désarchiver" : "Archiver"}
                </Btn>
                <Btn small kind="danger" icon="Trash2" onClick={() => setDel(cur)}>
                  Supprimer…
                </Btn>
              </div>
              <p className="muted small mt">Archiver garde l'historique et retire l'élément des listes de choix. Supprimer n'est possible qu'après avoir déplacé ce qui y est rattaché ; c'est inscrit au journal.</p>
            </div>
          )}
        </div>
      </div>
      {del && (
        <DeleteUnit
          e={del}
          count={fiches(del.id) + people(del.id) + kids(del.id).length}
          kids={kids(del.id).length}
          onClose={() => setDel(null)}
          onDone={async () => {
            setDel(null);
            setSel(undefined);
            await bootstrap();
            reload();
          }}
        />
      )}
    </div>
  );
}

function DeleteUnit({ e, count, kids, onClose, onDone }: { e: Entity; count: number; kids: number; onClose: () => void; onDone: () => void }) {
  const notify = useStore((s) => s.notify);
  const db = useStore((s) => s.db);
  const delEntity = useStore((s) => s.deleteEntity);
  const [into, setInto] = useState(e.f.parent || "");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      if (count && into) {
        // Les départements suivent dans la direction choisie ; tout le reste est rattaché à l'élément choisi
        for (const k of Object.values(db.entities).filter((x) => x.type === "actor" && x.f.parent === e.id)) await api.put(`/api/entities/${encodeURIComponent(k.id)}`, { type: "actor", name: k.name, f: { ...k.f, parent: db.entities[into]?.f.kind === "Direction" ? into : db.entities[into]?.f.parent } });
        await api.post(`/api/entities/${encodeURIComponent(e.id)}/merge`, { into });
      } else delEntity(e.id);
      notify(`« ${e.name} » supprimé${count ? `, tout est rattaché à ${db.entities[into]?.name}` : ""}`, "warn");
      onDone();
    } catch (err: any) {
      notify(err.message, "err");
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Supprimer « ${e.name} » ?`}
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="danger" icon="Trash2" disabled={busy || (count > 0 && !into)} onClick={go}>
            {count ? "Déplacer et supprimer" : "Supprimer"}
          </Btn>
        </>
      }
    >
      {count ? (
        <div className="stack">
          <p>
            Des fiches, des personnes{kids ? ` et ${kids} département(s)` : ""} y sont rattachées. Choisissez où les déplacer avant de supprimer.
          </p>
          <label>
            <span className="lbl">Déplacer vers</span>
            <OrgSelect value={into} onChange={setInto} placeholder="Choisir…" />
          </label>
        </div>
      ) : (
        <p>Rien n'y est rattaché : la suppression est inscrite au journal.</p>
      )}
    </Modal>
  );
}
