import React, { useMemo, useState } from "react";
import { useStore } from "../model/store";
import { CATALOG_ICONS, DEFAULT_CATALOG, QUESTION_SETS, catalogOf, nextInventory, type DeviceCatalog, type DeviceType, type QuestionSet } from "../model/catalog";
import { Badge, Btn, Card, Hint, Icon } from "../ui/kit";

// =====================================================================
// Paramètres → Types de matériel (administrateurs) : familles, types,
// vignettes, questions posées et préfixe des numéros d'inventaire.
// Un type déjà utilisé par des fiches ne se renomme ni ne se supprime :
// on l'archive (il disparaît du formulaire, les fiches le gardent).
// =====================================================================

const INFRA_KINDS = ["Serveur physique", "Serveur IA (GPU)", "Cluster / hyperviseur", "Stockage / sauvegarde", "Équipement réseau", "Pare-feu", "Terminal / IoT"];

export default function CatalogEditor({ isAdmin }: { isAdmin: boolean }) {
  const db = useStore((s) => s.db);
  const setCatalog = useStore((s) => s.setCatalog);
  const notify = useStore((s) => s.notify);
  const saved = catalogOf(db);
  const [open, setOpen] = useState(false);
  const [c, setC] = useState<DeviceCatalog>(() => structuredClone(saved));
  const [newFam, setNewFam] = useState("");
  const dirty = JSON.stringify(c) !== JSON.stringify(saved);

  const used = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of Object.values(db.entities)) {
      const k = e.type === "device" ? e.f.kind : e.type === "infra" ? e.f.hardwareType : undefined;
      if (k) m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }, [db.entities]);

  const upd = (i: number, patch: Partial<DeviceType>) => setC((p) => ({ ...p, types: p.types.map((t, j) => (j === i ? { ...t, ...patch } : t)) }));
  const save = () => {
    const names = c.types.map((t) => t.name.trim().toLowerCase());
    if (names.some((n) => !n)) return notify("Chaque type doit avoir un nom", "err");
    if (new Set(names).size !== names.length) return notify("Deux types portent le même nom", "err");
    for (const t of saved.types) if ((used.get(t.name) || 0) && !c.types.some((x) => x.name === t.name)) return notify(`« ${t.name} » est utilisé par des fiches : archivez-le plutôt que de le supprimer`, "err");
    setCatalog({ ...c, types: c.types.map((t) => ({ ...t, name: t.name.trim() })) });
    notify("Catalogue du matériel enregistré");
  };

  const favCount = new Set(c.types.filter((t) => t.favorite && !t.archived).map((t) => t.name.replace(/\s*« .+ »$/, ""))).size;
  return (
    <Card
      title={
        <span className="row gap-s">
          <Icon name="Laptop" size={16} /> Types de matériel
        </span>
      }
      actions={
        <Btn small kind={open ? "ghost" : "default"} icon={open ? "ChevronUp" : "Pencil"} onClick={() => setOpen(!open)}>
          {open ? "Replier" : "Modifier le catalogue"}
        </Btn>
      }
    >
      <p className="muted small">
        Les types proposés dans « Nouveau matériel » : {saved.types.filter((t) => !t.archived).length} types en {saved.families.length} familles, dont {new Set(saved.types.filter((t) => t.favorite && !t.archived).map((t) => t.name.replace(/\s*« .+ »$/, ""))).size} en vignettes.
        Numéros d'inventaire : {saved.inventoryPrefix ? <b className="mono">{nextInventory(db, saved.inventoryPrefix)}</b> : "pas de numérotation automatique"}.
      </p>
      {open && (
        <div className="stack mt-s">
          {!isAdmin && (
            <div className="callout warn">
              <Icon name="Lock" />
              <div className="small">Réservé aux administrateurs : vous pouvez consulter le catalogue, pas le modifier.</div>
            </div>
          )}
          <div className="form-grid">
            <label>
              <span className="lbl">
                Préfixe des n° d'inventaire <Hint text="Les numéros proposés prennent la forme préfixe + année + numéro, ex. INV-2026-0042. Laissez vide si Dyneff a déjà sa propre numérotation : le champ se remplit alors à la main." />
              </span>
              <input value={c.inventoryPrefix} disabled={!isAdmin} placeholder="ex. INV-" onChange={(e) => setC({ ...c, inventoryPrefix: e.target.value.replace(/[^A-Za-z0-9_-]/g, "") })} />
            </label>
            <label className="span2">
              <span className="lbl">Familles</span>
              <div className="row wrap gap-s">
                {c.families.map((fam) => {
                  const n = c.types.filter((t) => t.family === fam).length;
                  return (
                    <span key={fam} className="chip">
                      {fam} <span className="muted">· {n}</span>
                      {isAdmin && !n && (
                        <button className="link-plain" title="Retirer la famille" onClick={() => setC({ ...c, families: c.families.filter((x) => x !== fam) })}>
                          {" "}×
                        </button>
                      )}
                    </span>
                  );
                })}
                {isAdmin && (
                  <span className="row gap-s">
                    <input style={{ width: 160 }} value={newFam} placeholder="Nouvelle famille" onChange={(e) => setNewFam(e.target.value)} />
                    <Btn small disabled={!newFam.trim() || c.families.includes(newFam.trim())} onClick={() => (setC({ ...c, families: [...c.families, newFam.trim()] }), setNewFam(""))}>
                      Ajouter
                    </Btn>
                  </span>
                )}
              </div>
            </label>
          </div>
          <div className="grid-edit">
            <table>
              <thead>
                <tr>
                  <th title="Vignette en tête du formulaire">Vignette</th>
                  <th>Nom</th>
                  <th>Famille</th>
                  <th>Icône</th>
                  <th>Questions posées</th>
                  <th>Fiche créée</th>
                  <th>Fiches</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {c.types.map((t, i) => {
                  const n = used.get(t.name) || 0;
                  const wasUsed = !!saved.types.find((x) => x.name === t.name) && n > 0;
                  return (
                    <tr key={i} className={t.archived ? "muted" : ""}>
                      <td style={{ textAlign: "center" }}>
                        <input type="checkbox" style={{ width: "auto" }} disabled={!isAdmin || t.archived} checked={!!t.favorite} onChange={(e) => upd(i, { favorite: e.target.checked })} />
                      </td>
                      <td>
                        <input value={t.name} disabled={!isAdmin || wasUsed} title={wasUsed ? "Utilisé par des fiches : ne se renomme pas" : undefined} onChange={(e) => upd(i, { name: e.target.value })} />
                      </td>
                      <td>
                        <select value={t.family} disabled={!isAdmin} onChange={(e) => upd(i, { family: e.target.value })}>
                          {[...new Set([...c.families, t.family])].map((f) => (
                            <option key={f}>{f}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <span className="row gap-s" style={{ paddingLeft: 8 }}>
                          <Icon name={t.icon} size={15} />
                          <select value={t.icon} disabled={!isAdmin} onChange={(e) => upd(i, { icon: e.target.value })}>
                            {[...new Set([...CATALOG_ICONS, t.icon])].map((ic) => (
                              <option key={ic}>{ic}</option>
                            ))}
                          </select>
                        </span>
                      </td>
                      <td>
                        <select value={t.questions} disabled={!isAdmin} onChange={(e) => upd(i, { questions: e.target.value as QuestionSet })}>
                          {(Object.keys(QUESTION_SETS) as QuestionSet[]).map((q) => (
                            <option key={q} value={q}>
                              {QUESTION_SETS[q]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          value={t.target === "infra" ? `infra:${t.infraKind}` : "device"}
                          disabled={!isAdmin || wasUsed}
                          onChange={(e) => (e.target.value === "device" ? upd(i, { target: "device", infraKind: undefined }) : upd(i, { target: "infra", infraKind: e.target.value.slice(6) }))}
                        >
                          <option value="device">Matériel du parc</option>
                          {INFRA_KINDS.map((k) => (
                            <option key={k} value={`infra:${k}`}>
                              Infrastructure : {k}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="num">{n ? <Badge>{n}</Badge> : <span className="muted small">—</span>}</td>
                      <td>
                        {isAdmin &&
                          (wasUsed ? (
                            <button className="link-plain small" style={{ padding: "0 8px" }} onClick={() => upd(i, { archived: !t.archived, favorite: t.archived ? t.favorite : false })}>
                              {t.archived ? "Réactiver" : "Archiver"}
                            </button>
                          ) : (
                            <button className="icon-btn sm" title="Supprimer ce type" onClick={() => setC({ ...c, types: c.types.filter((_, j) => j !== i) })}>
                              <Icon name="Trash2" size={13} />
                            </button>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {isAdmin && (
            <div className="row gap-s">
              <Btn small icon="Plus" onClick={() => setC({ ...c, types: [...c.types, { name: "", family: c.families[0] || "Autre", icon: "Package", questions: "aucune", target: "device" }] })}>
                Ajouter un type
              </Btn>
              <span className="muted small">{favCount} vignette(s) · quatre se lisent le mieux. Les types d'un même nom suivi d'une précision entre « » (PC cyber « Internet » / « réseau ») partagent une vignette.</span>
              <span className="grow" />
              <Btn small kind="ghost" onClick={() => setC(structuredClone(DEFAULT_CATALOG))} title="Revient à la liste livrée avec DynMapSI (à enregistrer ensuite)">
                Catalogue d'origine
              </Btn>
              <Btn small kind="ghost" disabled={!dirty} onClick={() => setC(structuredClone(saved))}>
                Annuler
              </Btn>
              <Btn small kind="primary" icon="Check" disabled={!dirty} onClick={save}>
                Enregistrer le catalogue
              </Btn>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
