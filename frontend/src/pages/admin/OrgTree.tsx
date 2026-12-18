import React, { useMemo, useState } from "react";
import { byType, useStore } from "../../model/store";
import type { Entity } from "../../model/types";
import { api } from "../../api";
import { isWithin, solutionInUnit } from "../../model/solution";
import { directions, orgUnits } from "../../model/usage";
import { byOrgOrder, slug, unitLabel } from "../../model/org";
import { Badge, Btn, EntityPicker, Icon, Modal } from "../../ui/kit";
import { OrgSelect, type AdminUser } from "./AccessEditor";

// =====================================================================
// Directions et départements (point 17, maquette 4). Depuis le 16 décembre,
// l'organigramme de décembre 2026 sur trois niveaux : direction, sous-direction
// (Détail, Wholesale, Marchés, Ressources humaines) et équipes, chacune avec
// son responsable. On ajoute, renomme, déplace, archive ou supprime ; avant de
// supprimer, les fiches et les personnes rattachées sont déplacées.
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
  // Ordre de l'organigramme ; une sous-direction passe avant les équipes
  const dirs = useMemo(() => directions(db).concat(units.filter((u) => u.f.kind === "Direction" && !u.f.parent && u.f.archived)), [db, units]);
  const kids = (id: string) => units.filter((u) => u.f.parent === id).sort(byOrgOrder);
  const within = (id: string) => units.filter((u) => isWithin(db, u.id, id));
  // Le mot « sous-direction » n'est pas employé (16 décembre) : la structure est gardée, l'étiquette suit le niveau
  const tag = (e: Entity) => unitLabel(db.entities, e);
  const apps = byType(db, "application");
  const fiches = (id: string) => apps.filter((a) => !a.f.allCompany && solutionInUnit(db, a, id)).length;
  const people = (id: string) => users.filter((u) => u.active && u.org_unit && isWithin(db, u.org_unit, id)).length;
  const nq = q.trim().toLowerCase();
  const hit = (e: Entity) => e.name.toLowerCase().includes(nq) || String(e.f.manager || "").toLowerCase().includes(nq);
  const match = (e: Entity) => !nq || within(e.id).some(hit) || [...ancestors(e)].some(hit);
  const ancestors = (e: Entity) => {
    const out: Entity[] = [];
    for (let p = e.f.parent, i = 0; p && db.entities[p] && i < 8; p = db.entities[p].f.parent, i++) out.push(db.entities[p]);
    return out;
  };
  const cur = sel ? db.entities[sel] : undefined;

  const addDirection = () => {
    const name = window.prompt("Nom de la nouvelle direction");
    if (!name?.trim()) return;
    const e = upsert({ id: `dir-${slug(name)}`, type: "actor", name: name.trim(), f: { kind: "Direction" } });
    setSel(e.id);
    notify(`Direction « ${e.name} » ajoutée`);
  };
  const addDept = (dir: Entity) => {
    const name = window.prompt(`Nom du nouveau département ou de la nouvelle équipe de ${dir.name}`);
    if (!name?.trim()) return;
    const e = upsert({ id: `org-${slug(name)}-${slug(dir.name).slice(0, 12)}`, type: "actor", name: name.trim(), f: { kind: "Département", parent: dir.id } });
    setSel(e.id);
    notify(`« ${e.name} » ajouté à ${dir.name}`);
  };
  const save = (e: Entity, patch: Partial<Entity>) => upsert({ ...e, ...patch, f: { ...e.f, ...(patch.f || {}) } });

  const node = (e: Entity, depth: number) => (
    <button key={e.id} type="button" className={`org-n ${sel === e.id ? "on" : ""} ${e.f.archived ? "archived" : ""}`} style={{ paddingLeft: 12 + depth * 24 }} onClick={() => (setSel(e.id), setRename(e.name))}>
      {(depth === 0 || e.f.sub) && <Icon name="Building" size={15} />}
      <span className={depth === 0 || e.f.sub ? "b" : ""}>{e.name}</span>
      <span className={`org-tag${e.f.filiale ? " fil" : ""}`}>{tag(e)}</span>
      {e.f.manager && <span className="muted small org-head">{e.f.manager}</span>}
      <span className="grow" />
      {e.f.filiale && (e.f.company && db.entities[e.f.company] ? <span className="muted small org-head">{db.entities[e.f.company].name}</span> : <span className="small org-head" style={{ color: "#B54708" }}>société à rattacher</span>)}
      <span className="muted small" style={{ whiteSpace: "nowrap" }}>
        {fiches(e.id)} fiche{fiches(e.id) > 1 ? "s" : ""} · {people(e.id)} pers.
      </span>
    </button>
  );

  // Une branche : l'élément, puis ses équipes (trois niveaux au plus)
  const branch = (e: Entity, depth: number): React.ReactNode => (
    <React.Fragment key={e.id}>
      {node(e, depth)}
      {kids(e.id)
        .filter((k) => (showArchived || !k.f.archived) && match(k))
        .map((k) => branch(k, depth + 1))}
    </React.Fragment>
  );

  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Directions et départements</h2>
          <p className="muted">L'organisation sert partout : rattacher une solution, filtrer le Référentiel et la capacité, rattacher une personne. D'après l'organigramme de décembre 2026, revu avec François le 16 décembre : directions, départements et équipes, chacun avec son responsable. Un outil d'une équipe compte aussi pour son département et sa direction.</p>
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
              <div key={d.id}>{branch(d, 0)}</div>
            ))}
        </div>
        <div className="stack">
          {!cur ? (
            <div className="card muted">Choisissez une direction, un département ou une équipe pour le renommer, le déplacer, lui ajouter une équipe, l'archiver ou le supprimer.</div>
          ) : (
            <div className="card">
              <div className="row gap-s mb-s">
                <h3 className="grow" style={{ margin: 0 }}>
                  {cur.name}
                </h3>
                <Badge color="#018752">{tag(cur)}</Badge>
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
                  <label className="span2">
                    <span className="lbl">Société du groupe</span>
                    <EntityPicker value={cur.f.company} types={["actor"]} kinds={["Société du groupe"]} onChange={(v) => save(cur, { f: { company: v } })} />
                  </label>
                ) : (
                  <label className="span2">
                    <span className="lbl">Rattaché à</span>
                    <select value={cur.f.parent || ""} onChange={(e) => (save(cur, { f: { parent: e.target.value } }), notify("Déplacé"))}>
                      {orgUnits(db)
                        .filter((u) => u.depth < 2 && !isWithin(db, u.id, cur.id))
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {"\u00a0\u00a0\u00a0\u00a0".repeat(u.depth)}
                            {u.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {cur.f.kind !== "Direction" && (
                  <label className="span2 row gap-s" style={{ alignItems: "flex-start", flexDirection: "row" }}>
                    <input type="checkbox" checked={!!cur.f.sub} onChange={(e) => save(cur, { f: { sub: e.target.checked || undefined, filiale: e.target.checked ? undefined : cur.f.filiale } })} />
                    <span>C'est une direction, rattachée à une autre (comme les Ressources humaines sous les Services Support)</span>
                  </label>
                )}
                {cur.f.kind !== "Direction" && (
                  <label className="span2 row gap-s" style={{ alignItems: "flex-start", flexDirection: "row" }}>
                    <input type="checkbox" checked={!!cur.f.filiale} onChange={(e) => save(cur, { f: { filiale: e.target.checked || undefined, sub: e.target.checked ? undefined : cur.f.sub } })} />
                    <span>C'est une filiale (comme Alegri sous les Filiales de détail)</span>
                  </label>
                )}
                {cur.f.filiale && (
                  <label className="span2">
                    <span className="lbl">Société du groupe</span>
                    <EntityPicker value={cur.f.company} types={["actor"]} kinds={["Société du groupe"]} onChange={(v) => save(cur, { f: { company: v } })} />
                    <span className="muted small">Cocher la filiale dans « Qui l'utilise » ajoute aussi cette société aux sociétés utilisatrices.</span>
                  </label>
                )}
                <label className="span2">
                  <span className="lbl">Responsable</span>
                  <input value={cur.f.manager || ""} placeholder="Prénom Nom" onChange={(e) => save(cur, { f: { manager: e.target.value || undefined } })} />
                </label>
              </div>
              <p className="small mt">
                <b>{fiches(cur.id)}</b> solution(s) et <b>{people(cur.id)}</b> personne(s) rattachée(s)
                {kids(cur.id).length ? ", départements et équipes compris" : ""}.
                {cur.f.deputy ? ` Adjoint : ${cur.f.deputy}.` : ""}
              </p>
              <div className="row wrap gap-s mt-s">
                {ancestors(cur).length < 2 && (
                  <Btn small icon="Plus" onClick={() => addDept(cur)}>
                    Ajouter une équipe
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
        // Les équipes rattachées suivent sous l'élément choisi ; tout le reste y est rattaché
        for (const k of Object.values(db.entities).filter((x) => x.type === "actor" && x.f.parent === e.id)) await api.put(`/api/entities/${encodeURIComponent(k.id)}`, { type: "actor", name: k.name, f: { ...k.f, parent: into } });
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
            Des fiches, des personnes{kids ? ` et ${kids} équipe(s)` : ""} y sont rattachées. Choisissez où les déplacer avant de supprimer.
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
