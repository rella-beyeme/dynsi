import React, { useMemo, useState } from "react";
import { byType, useStore } from "../../model/store";
import type { EntityType, FieldDef, FieldType } from "../../model/types";
import { FIELDS, TYPES, fieldsFor } from "../../model/schema";
import { SOLUTION_STEPS } from "../../ui/SolutionForm";
import { Badge, Btn, Icon } from "../../ui/kit";
import { go } from "../../ui/nav";

// =====================================================================
// Champs des fiches (point 19, maquette 5) : un onglet par type de fiche,
// les champs rangés par étape du formulaire. Les champs DynMapSI sont
// fixes ; ceux qu'on ajoute se règlent ici : libellé, aide, format, choix,
// étape, qui le voit. « Obligatoire » est déconseillé.
// =====================================================================

const TABS: [EntityType, string][] = [
  ["application", "Solutions"],
  ["infra", "Serveurs et VM"],
  ["data", "Bases de données"],
  ["vendor", "Fournisseurs"],
  ["device", "Matériel"],
];
const FORMATS: [FieldType, string][] = [
  ["text", "Texte court"],
  ["textarea", "Texte long"],
  ["number", "Nombre"],
  ["money", "Montant €"],
  ["date", "Date"],
  ["bool", "Oui / non"],
  ["select", "Liste de choix"],
  ["multiselect", "Choix multiples"],
  ["url", "Lien"],
];
const FORMAT_FR = Object.fromEntries(FORMATS) as Record<string, string>;
const VIS: [NonNullable<FieldDef["visibility"]>, string][] = [
  ["all", "Tout le monde"],
  ["direction", "DSI et déclarants de la direction concernée"],
  ["dsi", "DSI seulement"],
];

/** Étapes (solutions) ou rubriques (autres fiches) : nom affiché → groupe enregistré */
function sectionsFor(type: EntityType): { label: string; group: string; match: (d: FieldDef) => boolean }[] {
  if (type === "application")
    return SOLUTION_STEPS.map((s, i) => ({
      label: `Étape ${i + 1} · ${s.label}`,
      group: (s.groups || [])[0] || "Personnalisé",
      match: (d: FieldDef) => (s.keys || []).includes(d.key) || (s.groups || []).includes(d.group || "") || (!!s.rest && !!d.custom && !SOLUTION_STEPS.some((x) => (x.groups || []).includes(d.group || ""))),
    }));
  const groups = [...new Set([...FIELDS[type].filter((d) => !d.hidden).map((d) => d.group || "Général"), "Personnalisé"])];
  return groups.map((g) => ({ label: g, group: g, match: (d: FieldDef) => (d.group || "Général") === g || (g === "Personnalisé" && !!d.custom && !groups.slice(0, -1).includes(d.group || "")) }));
}

export function FieldsEditor() {
  const db = useStore((s) => s.db);
  const setCF = useStore((s) => s.setCustomFields);
  const notify = useStore((s) => s.notify);
  const [type, setType] = useState<EntityType>("application");
  const [sel, setSel] = useState<string>();
  const [draft, setDraft] = useState<FieldDef | null>(null);
  const custom = db.customFields[type] || [];
  const all = useMemo(() => fieldsFor(type, custom).filter((d) => !d.hidden), [type, custom]);
  const sections = sectionsFor(type);
  const filled = (key: string) => byType(db, type).filter((e) => e.f[key] !== undefined && e.f[key] !== null && e.f[key] !== "" && !(Array.isArray(e.f[key]) && !e.f[key].length)).length;
  const total = byType(db, type).length;

  const open = (d: FieldDef) => {
    setSel(d.key);
    setDraft(d.custom ? { ...d, visibility: d.visibility || (d.dsiOnly ? "dsi" : "all") } : null);
  };
  const add = () => {
    const d: FieldDef = { key: "", label: "", type: "text", group: sections[0].group === "Personnalisé" ? "Personnalisé" : sections[0].group, visibility: "all", custom: true };
    setSel("__new");
    setDraft(d);
  };
  const save = () => {
    if (!draft) return;
    const label = draft.label.trim();
    if (!label) return notify("Donnez un libellé au champ", "err");
    let key = draft.key;
    if (!key) {
      key = "cf_" + label.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
      if ([...FIELDS[type], ...custom].some((f) => f.key === key)) return notify("Un champ porte déjà ce nom", "err");
    }
    const clean: FieldDef = {
      key,
      label,
      type: draft.type,
      group: draft.group,
      help: draft.help?.trim() || undefined,
      options: draft.type === "select" || draft.type === "multiselect" ? (draft.options || []).filter(Boolean) : undefined,
      visibility: draft.visibility || "all",
      required: draft.required || undefined,
    };
    const next = custom.some((c) => c.key === key) ? custom.map((c) => (c.key === key ? clean : c)) : [...custom, clean];
    setCF(type, next);
    setSel(key);
    setDraft({ ...clean, custom: true });
    notify(`Champ « ${label} » enregistré`);
  };
  const remove = () => {
    if (!draft?.key) return;
    setCF(type, custom.filter((c) => c.key !== draft.key));
    notify(`Champ « ${draft.label} » retiré : ses valeurs sont masquées, pas effacées`, "warn");
    setSel(undefined);
    setDraft(null);
  };
  const move = (key: string, dir: -1 | 1) => {
    const i = custom.findIndex((c) => c.key === key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= custom.length) return;
    const next = [...custom];
    [next[i], next[j]] = [next[j], next[i]];
    setCF(type, next);
  };

  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Champs des fiches</h2>
          <p className="muted">Ce que l'on demande à chaque étape. Les champs DynMapSI sont fixes ; les vôtres s'ajoutent où vous voulez.</p>
        </div>
        <div className="row gap-s">
          {type === "application" && (
            <Btn icon="Eye" title="Ouvre le formulaire de déclaration, sans rien créer tant qu'il n'y a pas de nom" onClick={() => (window as any).__create("application")}>
              Aperçu du formulaire
            </Btn>
          )}
          <Btn kind="primary" icon="Plus" onClick={add}>
            Ajouter un champ
          </Btn>
        </div>
      </div>
      <div className="typetabs">
        {TABS.map(([t, l]) => (
          <button key={t} className={t === type ? "on" : ""} onClick={() => (setType(t), setSel(undefined), setDraft(null))}>
            <Icon name={TYPES[t].icon} size={15} />
            {l} <span className="cnt">{fieldsFor(t, db.customFields[t]).filter((d) => !d.hidden).length}</span>
          </button>
        ))}
      </div>
      {type === "device" && (
        <p className="muted small">
          Les questions propres à chaque type de matériel se règlent dans{" "}
          <button className="link-plain" onClick={() => go("parametres", { section: "materiel" })}>
            Types de matériel
          </button>
          .
        </p>
      )}
      <div className="fields-grid">
        <div className="card pad-0">
          {sections.map((s) => {
            const defs = all.filter(s.match);
            if (!defs.length && s.group !== draft?.group) return null;
            return (
              <div key={s.label}>
                <div className="fld-step">{s.label}</div>
                {defs.map((d) => (
                  <button key={d.key} type="button" className={`fld-row ${sel === d.key ? "on" : ""}`} onClick={() => open(d)}>
                    <b>{d.label}</b>
                    <span className="fld-t">{FORMAT_FR[d.type] || (d.type === "ref" || d.type === "refs" ? "Lien vers une fiche" : d.type === "alternatives" ? "Liste de solutions" : d.type === "applist" ? "Liste d'applications" : d.type)}</span>
                    {d.custom && <Badge color="#175CD3">ajouté</Badge>}
                    {d.required && <Badge color="#B42318">obligatoire</Badge>}
                    <span className="grow" />
                    <span className="small" style={{ color: d.dsiOnly || d.visibility === "dsi" ? "#B42318" : d.visibility === "direction" ? "#b45309" : "#64748b" }}>
                      {d.dsiOnly || d.visibility === "dsi" ? "DSI seulement" : d.visibility === "direction" ? "direction concernée" : d.custom ? "tout le monde" : "DynMapSI · fixe"}
                    </span>
                    {d.custom && (
                      <span className="row gap-xs" onClick={(e) => e.stopPropagation()}>
                        <span className="icon-btn sm" role="button" title="Monter" onClick={() => move(d.key, -1)}>
                          <Icon name="ChevronUp" size={13} />
                        </span>
                        <span className="icon-btn sm" role="button" title="Descendre" onClick={() => move(d.key, 1)}>
                          <Icon name="ChevronDown" size={13} />
                        </span>
                      </span>
                    )}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        <div className="card">
          {!sel ? (
            <p className="muted">Choisissez un champ pour le régler, ou ajoutez-en un.</p>
          ) : !draft ? (
            (() => {
              const d = all.find((x) => x.key === sel);
              return d ? (
                <div className="stack">
                  <h3 style={{ margin: 0 }}>{d.label}</h3>
                  <Badge color="#64748b">Champ DynMapSI, fixe</Badge>
                  {d.help && <p className="small muted">{d.help}</p>}
                  <p className="small">
                    Rempli sur <b>{filled(d.key)}</b> fiche(s) sur {total}.
                  </p>
                </div>
              ) : null;
            })()
          ) : (
            <div className="stack">
              <h3 style={{ margin: 0 }}>{draft.key ? draft.label || "Champ" : "Nouveau champ"}</h3>
              <label>
                <span className="lbl">Libellé</span>
                <input autoFocus value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="ex. Langage principal" />
              </label>
              <label>
                <span className="lbl">Aide affichée sous le champ</span>
                <input value={draft.help || ""} onChange={(e) => setDraft({ ...draft, help: e.target.value })} placeholder="ex. WinDev, .NET, Java" />
              </label>
              <div className="form-grid">
                <label>
                  <span className="lbl">Format</span>
                  <select value={draft.type} disabled={!!draft.key} onChange={(e) => setDraft({ ...draft, type: e.target.value as FieldType })}>
                    {FORMATS.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="span2">
                  <span className="lbl">{type === "application" ? "Étape" : "Rubrique"}</span>
                  <select value={draft.group} onChange={(e) => setDraft({ ...draft, group: e.target.value })}>
                    {sections.map((s) => (
                      <option key={s.label} value={s.group}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {(draft.type === "select" || draft.type === "multiselect") && (
                <label>
                  <span className="lbl">Choix, un par ligne</span>
                  <textarea rows={4} value={(draft.options || []).join("\n")} onChange={(e) => setDraft({ ...draft, options: e.target.value.split("\n").map((x) => x.trim()) })} />
                </label>
              )}
              <fieldset className="plain-fs">
                <legend className="lbl">Qui le voit</legend>
                {VIS.map(([v, l]) => (
                  <label key={v} className="row gap-s small">
                    <input type="radio" name="vis" checked={(draft.visibility || "all") === v} onChange={() => setDraft({ ...draft, visibility: v })} /> {l}
                  </label>
                ))}
              </fieldset>
              <label className="row gap-s small">
                <input type="checkbox" checked={!!draft.required} onChange={(e) => setDraft({ ...draft, required: e.target.checked })} /> Obligatoire pour terminer la fiche
                <span className="muted">(déconseillé : le déclarant remplit ce qu'il peut)</span>
              </label>
              {draft.key && (
                <div className="callout small">
                  <Icon name="Info" size={15} />
                  <div>
                    Déjà rempli sur <b>{filled(draft.key)}</b> fiche(s) sur {total}. Le supprimer masque ces valeurs sans les effacer.
                  </div>
                </div>
              )}
              <div className="row gap-s">
                {draft.key && (
                  <Btn kind="danger" icon="Trash2" onClick={remove}>
                    Supprimer
                  </Btn>
                )}
                <span className="grow" />
                <Btn kind="primary" icon="Check" onClick={save}>
                  Enregistrer
                </Btn>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
