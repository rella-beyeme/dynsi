import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import { orgUnits } from "../model/usage";
import { Badge, Btn, Icon, Modal } from "./kit";
import { fillListCSV } from "./CollectReport";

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
  const companies = useMemo(() => Object.values(db.entities).filter((e) => e.type === "actor" && e.f.kind === "Société du groupe" && !e.f.archived && e.f.consolidation !== "Mise en équivalence").sort((a, b) => a.name.localeCompare(b.name, "fr")), [db]);
  const isCompany = db.entities[unit]?.f.kind === "Société du groupe";
  // Une filiale choisie : sa société du groupe est ajoutée aussi (16 décembre)
  const filialeCo: string | undefined = db.entities[unit]?.f.filiale ? db.entities[unit]?.f.company : undefined;

  const known = useMemo(() => {
    const m = new Map<string, string>();
    // Le nom ou un autre nom ; « B2B Router » et « B2BRouter » se reconnaissent aussi (point 117)
    for (const a of byType(db, "application"))
      for (const n of [a.name, ...String(a.f.otherNames || "").split(",")])
        if (norm(n)) (m.set(norm(n), a.id), m.set(norm(n).replace(/ /g, ""), a.id));
    return m;
  }, [db]);

  const lines = useMemo(() => {
    const seen = new Set<string>();
    return text
      .split(/\r?\n/)
      .map((l) => l.split("\t").map((c) => c.trim()))
      // L'en-tête de la liste à faire remplir (point 123) est ignoré
      .filter(([n]) => n && n.length <= 200 && !/^outil$/i.test(n))
      .filter(([n]) => (seen.has(norm(n)) ? false : (seen.add(norm(n)), true)))
      .slice(0, 300)
      .map(([name, editor, used]) => {
        const existing = known.get(norm(name)) || known.get(norm(name).replace(/ /g, ""));
        const e = existing ? db.entities[existing] : undefined;
        // Point 118 : un outil de toute l'entreprise n'a rien à recevoir ; une direction déjà indiquée non plus
        const mine = [...(e?.f.userServices || []), ...(e?.f.userEntities || [])];
        // Point 123 : « non » dans la colonne « On l'utilise ? » écarte la ligne
        const state: "new" | "add" | "all" | "already" | "no" = /^non\b/i.test(used || "") ? "no" : !e ? "new" : e.f.allCompany ? "all" : unit && mine.includes(unit) ? "already" : "add";
        return { name, editor: editor || undefined, existing, state };
      });
  }, [text, known, unit, db]);

  const todo = lines.filter((l, i) => !skip.has(i) && (l.state === "new" || l.state === "add")).length;
  const create = () => {
    if (!unit) return notify("Choisissez la direction ou le service qui utilise ces outils", "err");
    let added = 0,
      linked = 0;
    lines.forEach((l, i) => {
      if (skip.has(i)) return;
      if (l.existing) {
        const e = useStore.getState().db.entities[l.existing];
        if (l.state !== "add" || !e) return;
        upsert({ ...e, f: { ...e.f, ...(isCompany ? { userEntities: [...(e.f.userEntities || []), unit] } : { userServices: [...(e.f.userServices || []), unit], ...(filialeCo ? { userEntities: [...new Set([...(e.f.userEntities || []), filialeCo])] } : {}) }) } }, { silent: true });
        linked++;
      } else {
        if (l.state !== "new") return;
        upsert({ type: "application", name: l.name, f: { solutionType: ["Je ne sais pas"], editor: l.editor, ...(isCompany ? { userEntities: [unit] } : { userServices: [unit], ...(filialeCo ? { userEntities: [filialeCo] } : {}) }), status: "En production" } }, { silent: true });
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
          <Btn kind="primary" icon="Check" disabled={!todo} onClick={create}>
            Enregistrer {todo > 0 ? `${todo} outil(s)` : ""}
          </Btn>
        </>
      }
    >
      <div className="form-grid">
        <label className="span3">
          <span className="lbl">Utilisés par</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">Choisir la direction ou le service…</option>
            <optgroup label="Directions et départements">
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {"\u00a0\u00a0\u00a0\u00a0".repeat(u.depth)}
                  {u.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Sociétés du groupe (filiales)">
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        {/* Point 123 : un tour de table dans une filiale ou une direction */}
        <div className="span3 callout small">
          <Icon name="FileDown" size={15} />
          <div className="grow">
            Pour un tour de table : téléchargez la liste des outils déjà connus pour {unit ? <b>{db.entities[unit]?.name}</b> : "la structure choisie"}, faites-la compléter (une colonne « On l'utilise ? » et des lignes vides pour ceux qui manquent), puis collez-la ici.
          </div>
          <Btn small icon="Download" disabled={!unit} onClick={() => notify(`Liste téléchargée : ${fillListCSV(db, unit)} outil(s) déjà connu(s), et des lignes vides`)}>
            Liste à faire remplir
          </Btn>
        </div>
        <label className="span3">
          <span className="lbl">Les outils, un par ligne</span>
          <textarea
            rows={8}
            autoFocus
            value={text}
            placeholder={"Gamma\nChatGPT d'équipe\nSystemPay\t(vous pouvez coller les colonnes d'Excel : nom, éditeur, puis « oui » ou « non »)"}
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
                  {l.state === "no" ? (
                    <span className="small">
                      <Badge color="#64748b">non utilisé</Badge> écarté
                    </span>
                  ) : l.state === "all" ? (
                    <span className="small">
                      <Badge color="#64748b">toute l'entreprise</Badge> {db.entities[l.existing!]?.name} : déjà utilisé par tous, rien à faire
                    </span>
                  ) : l.state === "already" ? (
                    <span className="small">
                      <Badge color="#64748b">déjà indiqué</Badge> {db.entities[l.existing!]?.name} : votre direction y est déjà
                    </span>
                  ) : l.existing ? (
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
