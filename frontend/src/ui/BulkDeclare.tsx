import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import { orgUnits } from "../model/usage";
import { Badge, Btn, Icon, Modal } from "./kit";
import { fillListCSV } from "./CollectReport";
import { useMsg } from "../model/messages";
import { MsgText } from "./MsgText";
import { parseTSV, purposeText, readXlsx, toImportRows, type ImportRow } from "../model/bulkImport";

// =====================================================================
// Déclarer en liste (point 22) : on colle des noms d'outils, une ligne par
// outil (« Nom » ou « Nom ⇥ Éditeur » copié d'Excel). Chaque nouvel outil
// devient une fiche ; un outil déjà connu reçoit la direction comme
// utilisatrice. Sert aussi à la DSI pour reprendre une liste.
// 21 décembre : un fichier au format du modèle d'import (ou des colonnes
// collées avec leur en-tête) apporte aussi le type, la description, les
// liens, la direction et qui l'a signalé. Un outil déjà connu n'est que
// complété : ses champs déjà remplis ne changent pas.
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
  const mRound = useMsg("bulkRoundTable");
  const me = useStore((s) => s.me);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const units = useMemo(() => orgUnits(db), [db]);
  const [text, setText] = useState("");
  const [unit, setUnit] = useState(me?.org_unit && db.entities[me.org_unit] ? me.org_unit : "");
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const companies = useMemo(() => Object.values(db.entities).filter((e) => e.type === "actor" && e.f.kind === "Société du groupe" && !e.f.archived && e.f.consolidation !== "Mise en équivalence").sort((a, b) => a.name.localeCompare(b.name, "fr")), [db]);

  const known = useMemo(() => {
    const m = new Map<string, string>();
    // Le nom ou un autre nom ; « B2B Router » et « B2BRouter » se reconnaissent aussi (point 117)
    for (const a of byType(db, "application"))
      for (const n of [a.name, ...String(a.f.otherNames || "").split(",")])
        if (norm(n)) (m.set(norm(n), a.id), m.set(norm(n).replace(/ /g, ""), a.id));
    return m;
  }, [db]);

  const [file, setFile] = useState<{ name: string; raw: string[][] } | null>(null);
  const unitByName = useMemo(() => {
    const m = new Map<string, string>();
    for (const u of units) m.set(norm(u.name), u.id);
    for (const c of companies) m.set(norm(c.name), c.id);
    return m;
  }, [units, companies]);

  const parsed = useMemo(() => toImportRows(file ? file.raw : parseTSV(text)), [file, text]);
  const lines = useMemo(
    () =>
      parsed.rows.map((r: ImportRow) => {
        const existing = known.get(norm(r.name)) || known.get(norm(r.name).replace(/ /g, ""));
        const e = existing ? db.entities[existing] : undefined;
        // La colonne « Utilisé par » d'une ligne l'emporte sur le choix du haut
        const rowUnit = r.usedBy ? unitByName.get(norm(r.usedBy)) : undefined;
        const u = rowUnit || unit;
        const purpose = purposeText(r);
        // Ce que la ligne apporte à la fiche : sur une fiche existante, seulement les champs vides
        const fill: Record<string, any> = {};
        if (r.editor && !e?.f.editor) fill.editor = r.editor;
        if (r.type && r.type !== "Je ne sais pas" && (!e || !(e.f.solutionType || []).length || (e.f.solutionType || []).join() === "Je ne sais pas")) fill.solutionType = [r.type];
        if (purpose && !e?.f.businessPurpose) fill.businessPurpose = purpose;
        if (r.link && !e?.f.links) fill.links = r.link;
        if (r.testLink && !e?.f.testUrl) fill.testUrl = r.testLink;
        const mine = [...(e?.f.userServices || []), ...(e?.f.userEntities || [])];
        // Point 118 : un outil de toute l'entreprise n'a rien à recevoir ; point 123 : « non » écarte la ligne
        const state: "new" | "add" | "fill" | "all" | "already" | "no" = /^non\b/i.test(r.used || "")
          ? "no"
          : !e
            ? "new"
            : u && !e.f.allCompany && !mine.includes(u)
              ? "add"
              : Object.keys(fill).length
                ? "fill"
                : e.f.allCompany
                  ? "all"
                  : "already";
        return { ...r, existing, state, unit: u, unitLost: !!r.usedBy && !rowUnit, fill };
      }),
    [parsed, known, unit, db, unitByName]
  );
  const extras = (l: (typeof lines)[number]) => ["type", "description", "lien", "lien test"].filter((_, i) => [l.fill.solutionType, l.fill.businessPurpose, l.fill.links, l.fill.testUrl][i]);
  const readFile = async (f?: File | null) => {
    if (!f) return;
    try {
      const raw = /\.xlsx$/i.test(f.name) ? readXlsx(await f.arrayBuffer()) : parseTSV(await f.text());
      if (!raw.length) return notify("Ce fichier ne contient aucune ligne", "warn");
      setFile({ name: f.name, raw });
      setSkip(new Set());
    } catch {
      notify("Fichier illisible : enregistrez-le au format Excel (.xlsx)", "err");
    }
  };

  const todo = lines.filter((l, i) => !skip.has(i) && ["new", "add", "fill"].includes(l.state)).length;
  const create = () => {
    if (lines.some((l, i) => !skip.has(i) && ["new", "add"].includes(l.state) && !l.unit)) return notify("Choisissez la direction ou le service qui utilise ces outils", "err");
    let added = 0,
      linked = 0,
      completed = 0;
    lines.forEach((l, i) => {
      if (skip.has(i) || !["new", "add", "fill"].includes(l.state)) return;
      const u = l.unit;
      const uIsCompany = db.entities[u]?.f.kind === "Société du groupe";
      const uFilialeCo: string | undefined = db.entities[u]?.f.filiale ? db.entities[u]?.f.company : undefined;
      if (l.existing) {
        const e = useStore.getState().db.entities[l.existing];
        if (!e) return;
        const users =
          l.state === "add"
            ? uIsCompany
              ? { userEntities: [...(e.f.userEntities || []), u] }
              : { userServices: [...(e.f.userServices || []), u], ...(uFilialeCo ? { userEntities: [...new Set([...(e.f.userEntities || []), uFilialeCo])] } : {}) }
            : {};
        upsert({ ...e, f: { ...e.f, ...l.fill, ...users } }, { silent: true });
        if (l.state === "add") linked++;
        else completed++;
      } else {
        upsert(
          {
            type: "application",
            name: l.name,
            f: {
              solutionType: ["Je ne sais pas"],
              status: "En production",
              ...l.fill,
              ...(uIsCompany ? { userEntities: [u] } : { userServices: [u], ...(uFilialeCo ? { userEntities: [uFilialeCo] } : {}) }),
            },
          },
          { silent: true }
        );
        added++;
      }
    });
    notify(`${added} fiche(s) créée(s), ${linked} outil(s) déjà connu(s) rattaché(s)${completed ? `, ${completed} complété(s)` : ""}. Complétez-les quand vous pouvez.`);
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
            {mRound.on && <MsgText text={mRound.text} vars={{ structure: unit ? <b>{db.entities[unit]?.name}</b> : "la structure choisie" }} />}
          </div>
          <Btn small icon="Download" disabled={!unit} onClick={() => notify(`Liste téléchargée : ${fillListCSV(db, unit)} outil(s) déjà connu(s), et des lignes vides`)}>
            Liste à faire remplir
          </Btn>
        </div>
        <div className="span3 bulk-src">
          <span className="lbl grow">Les outils, un par ligne</span>
          <a className="btn btn-sm" href={`${import.meta.env.BASE_URL}modele-import-dynmapsi.xlsx`} download="Modele import DynMapSI.xlsx" title="Une ligne par outil : nom, éditeur, type, à quoi il sert, liens, qui l'utilise, qui l'a signalé">
            <Icon name="FileDown" size={14} /> Modèle Excel
          </a>
          <label className="btn btn-sm">
            <Icon name="Upload" size={14} /> Importer un fichier Excel
            <input type="file" accept=".xlsx,.csv,.tsv,.txt" hidden aria-label="Fichier Excel à importer" onChange={(e) => (readFile(e.target.files?.[0]), (e.target.value = ""))} />
          </label>
        </div>
        {file ? (
          <div className="span3 bulk-file">
            <Icon name="FileText" size={16} />
            <div className="grow">
              <b>{file.name}</b>
              <div className="muted small">
                {lines.length} outil(s)
                {parsed.mergedLines ? ` · ${parsed.mergedLines} ligne(s) en double regroupée(s)` : ""}
                {parsed.header ? "" : " · pas d'en-tête reconnu : seuls le nom et l'éditeur sont repris"}
              </div>
            </div>
            <Btn small onClick={() => (setFile(null), setSkip(new Set()))}>
              Retirer le fichier
            </Btn>
          </div>
        ) : (
          <label className="span3">
            <textarea
              rows={8}
              autoFocus
              value={text}
              aria-label="Les outils, un par ligne"
              placeholder={"Gamma\nChatGPT d'équipe\nSystemPay\t(vous pouvez coller les colonnes d'Excel : nom, éditeur, puis « oui » ou « non », ou les colonnes du modèle avec leur en-tête)"}
              onChange={(e) => (setText(e.target.value), setSkip(new Set()))}
            />
            {parsed.mergedLines > 0 && <span className="muted small">{parsed.mergedLines} ligne(s) en double regroupée(s).</span>}
          </label>
        )}
      </div>
      {lines.length > 0 && (
        <table className="tbl compact mt">
          <thead>
            <tr>
              <th>Outil</th>
              <th>Éditeur</th>
              {parsed.header && <th>Repris aussi</th>}
              <th>Ce qui sera fait</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} style={skip.has(i) ? { opacity: 0.45 } : undefined}>
                <td>
                  {l.name}
                  {l.merged > 1 && <span className="muted small"> · {l.merged} lignes</span>}
                </td>
                <td className="muted">{l.editor || "—"}</td>
                {parsed.header && (
                  <td className="small muted">
                    {extras(l).join(", ") || "—"}
                    {l.unit && l.unit !== unit && <div>pour {db.entities[l.unit]?.name}</div>}
                    {l.unitLost && <div className="warn-t">« {l.usedBy} » inconnu : {unit ? db.entities[unit]?.name : "choisissez en haut"}</div>}
                  </td>
                )}
                <td>
                  {l.state === "no" ? (
                    <span className="small">
                      <Badge color="#64748b">non utilisé</Badge> écarté
                    </span>
                  ) : l.state === "all" ? (
                    <span className="small">
                      <Badge color="#64748b">toute l'entreprise</Badge> {db.entities[l.existing!]?.name} : déjà utilisé par tous, rien à faire
                    </span>
                  ) : l.state === "fill" ? (
                    <span className="small">
                      <Badge color="#0e7490">déjà connu</Badge> {db.entities[l.existing!]?.name} : champs vides complétés
                    </span>
                  ) : l.state === "already" ? (
                    <span className="small">
                      <Badge color="#64748b">déjà indiqué</Badge> {db.entities[l.existing!]?.name} : votre direction y est déjà
                    </span>
                  ) : l.existing ? (
                    <span className="small">
                      <Badge color="#0e7490">déjà connu</Badge> {db.entities[l.existing]?.name} : votre direction est ajoutée aux utilisateurs{extras(l).length ? ", champs vides complétés" : ""}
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
