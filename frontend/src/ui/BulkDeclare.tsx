import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import { orgUnits } from "../model/usage";
import { Badge, Btn, Icon, Modal } from "./kit";

// =====================================================================
// Déclarer en liste (point 22) : on colle des noms d'outils, une ligne par
// outil (« Nom » ou « Nom ⇥ Éditeur » copié d'Excel). Chaque nouvel outil
// devient une fiche minimale ; un outil déjà connu reçoit seulement la
// direction comme utilisatrice. Sert aussi à la DSI pour reprendre une liste.
// =====================================================================

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function BulkDeclare({ onClose }: { onClose: () => void }) {
  const db = useStore((s) => s.db);
  const me = useStore((s) => s.me);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const units = useMemo(() => orgUnits(db), [db]);
  const [text, setText] = useState("");
  const [unit, setUnit] = useState(me?.org_unit && db.entities[me.org_unit] ? me.org_unit : "");
  const [skip, setSkip] = useState<Set<number>>(new Set());

  const known = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of byType(db, "application")) for (const n of [a.name, ...String(a.f.otherNames || "").split(",")]) if (norm(n)) m.set(norm(n), a.id);
    return m;
  }, [db]);

  const lines = useMemo(() => {
    const seen = new Set<string>();
    return text
      .split(/\r?\n/)
      .map((l) => l.split("\t").map((c) => c.trim()))
      .filter(([n]) => n && n.length <= 200)
      .filter(([n]) => (seen.has(norm(n)) ? false : (seen.add(norm(n)), true)))
      .slice(0, 300)
      .map(([name, editor]) => ({ name, editor: editor || undefined, existing: known.get(norm(name)) }));
  }, [text, known]);

  const create = () => {
    if (!unit) return notify("Choisissez la direction ou le service qui utilise ces outils", "err");
    let added = 0,
      linked = 0;
    lines.forEach((l, i) => {
      if (skip.has(i)) return;
      if (l.existing) {
        const e = useStore.getState().db.entities[l.existing];
        if (!e || (e.f.userServices || []).includes(unit)) return;
        upsert({ ...e, f: { ...e.f, userServices: [...(e.f.userServices || []), unit] } }, { silent: true });
        linked++;
      } else {
        upsert({ type: "application", name: l.name, f: { solutionType: ["Je ne sais pas"], editor: l.editor, userServices: [unit], status: "En production" } }, { silent: true });
        added++;
      }
    });
    notify(`${added} fiche(s) créée(s), ${linked} outil(s) déjà connu(s) rattaché(s) à votre direction. Complétez-les quand vous pouvez.`);
    onClose();
  };

  return (
    <Modal
      wide
      title="Déclarer en liste"
      onClose={onClose}
      footer={
        <>
          <span className="muted small grow">Seul le nom est demandé : vous compléterez chaque fiche ensuite.</span>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Check" disabled={!lines.length} onClick={create}>
            Enregistrer {lines.length - skip.size > 0 ? `${lines.length - skip.size} outil(s)` : ""}
          </Btn>
        </>
      }
    >
      <div className="form-grid">
        <label className="span3">
          <span className="lbl">Utilisés par</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">Choisir la direction ou le service…</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.depth ? "    " : ""}
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label className="span3">
          <span className="lbl">Les outils, un par ligne</span>
          <textarea
            rows={8}
            autoFocus
            value={text}
            placeholder={"Gamma\nChatGPT d'équipe\nSystemPay\t(vous pouvez coller deux colonnes d'Excel : nom, puis éditeur)"}
            onChange={(e) => (setText(e.target.value), setSkip(new Set()))}
          />
        </label>
      </div>
      {lines.length > 0 && (
        <table className="tbl compact mt">
          <thead>
            <tr>
              <th>Outil</th>
              <th>Éditeur</th>
              <th>Ce qui sera fait</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} style={skip.has(i) ? { opacity: 0.45 } : undefined}>
                <td>{l.name}</td>
                <td className="muted">{l.editor || "—"}</td>
                <td>
                  {l.existing ? (
                    <span className="small">
                      <Badge color="#0e7490">déjà connu</Badge> {db.entities[l.existing]?.name} : votre direction est ajoutée aux utilisateurs
                    </span>
                  ) : (
                    <Badge color="#018752">nouvelle fiche</Badge>
                  )}
                </td>
                <td>
                  <button
                    type="button"
                    className="icon-btn sm"
                    title={skip.has(i) ? "Reprendre cette ligne" : "Ne pas enregistrer cette ligne"}
                    onClick={() => setSkip((p) => (p.has(i) ? (p.delete(i), new Set(p)) : new Set(p.add(i))))}
                  >
                    <Icon name={skip.has(i) ? "RotateCcw" : "X"} size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
