import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity, EntityType } from "../model/types";
import { TYPES, fieldsFor, VALUE_LAYERS } from "../model/schema";
import { Badge, Bar, Btn, Empty, EntityPicker, Icon, Modal, fmtValue, openEntity } from "../ui/kit";
import { go } from "../ui/nav";
import { appCompleteness } from "./Dashboard";
import { parseCSV } from "../model/discovery";
import { contractCompanies, siegeDirections } from "../model/fields";
import { essentials, euro, isPending, monthlyCost, needsReview, solutionDirections, solutionInUnit } from "../model/solution";
import { BulkDeclare } from "../ui/BulkDeclare";
import { MoreMenu } from "../ui/MoreMenu";
import { openInventory } from "../ui/Inventory";
import { orgUnits } from "../model/usage";
import { dsiToDo, itScopeOf } from "../model/collect";
import { myDirection } from "../model/myDirection";

// Processus et flux ne sont plus gérés (8 décembre)
const ORDER: EntityType[] = ["application", "infra", "data", "actor", "site", "vendor"];

export default function Referential({ params }: { params: Record<string, string> }) {
  const db = useStore((s) => s.db);
  const canWrite = useStore((s) => s.canWrite);
  const role = useStore((s) => s.role);
  const declarant = role() === "declarant";
  const canRead = useStore((s) => s.canRead);
  // Déclarant : les solutions, plus les types de ses périmètres (l'organigramme reste en arrière-plan)
  const order = declarant ? ORDER.filter((t) => t === "application" || (t === "site" ? canWrite("site") : t !== "actor" && canRead(t))) : ORDER;
  const type = (order.includes(params.type as EntityType) ? params.type : "application") as EntityType;
  const [q, setQ] = useState("");
  const [dir, setDir] = useState(params.dir || "");
  // Filtre par direction ou par département (points 1 et 2), et par société du groupe (point 39)
  const dirs = useMemo(() => orgUnits(db), [db]);
  const siege = useMemo(() => siegeDirections(db), [db]);
  const [company, setCompany] = useState(params.societe || "");
  const [tag, setTag] = useState(params.etiquette || "");
  // Point 125 : filtrer par place dans l'activité (gestion, finance, outils techniques…)
  const [layer, setLayer] = useState(params.couche || "");
  // Point 93 : la DSI coche des fiches et les regroupe sous une solution mère
  const [picked, setPicked] = useState<string[]>([]);
  const [grouping, setGrouping] = useState(false);
  const companies = useMemo(() => Object.values(db.entities).filter((e) => e.type === "actor" && e.f.kind === "Société du groupe").sort((a, b) => a.name.localeCompare(b.name, "fr")), [db]);
  const username = useStore((s) => s.username)();
  const questions = type === "application" ? byType(db, "application").filter((e) => e.f.review === "Question" && e.f.reviewBy === username) : [];
  const [filters, setFilters] = useState<Record<string, string>>({});
  // Onglets « Solutions métier » / « Outils IT (DSI) » (point 50) et file de travail de la DSI (point 81)
  // Déclarant : seulement « Ma direction » et « Toutes » (17 décembre), sans le classement métier / IT
  const orgUnit = useStore((s) => s.me?.org_unit);
  const myDir = declarant && type === "application" ? myDirection(db, username, orgUnit) : "";
  const myDirTab = declarant && type === "application" && !!myDir && params.vue !== "tout";
  const scope = type === "application" && !declarant ? (params.vue === "it" ? "Outil IT (DSI)" : params.vue === "tout" ? "" : "Solution métier") : "";
  const dsiQueue = type === "application" && !declarant && params.dsi === "1";
  const appsAll = useMemo(() => byType(db, "application"), [db]);
  const scopeCount = (v: string) => appsAll.filter((e) => itScopeOf(e) === v).length;
  const queueCount = useMemo(() => appsAll.filter((e) => dsiToDo(e).length).length, [appsAll]);
  const [importOpen, setImportOpen] = useState(false);
  const [bulk, setBulk] = useState(false);
  const defs = fieldsFor(type, db.customFields[type]);
  const cols = defs.filter((d) => d.list);
  const filterable = defs.filter((d) => d.list && (d.type === "select" || d.type === "multiselect") && d.options?.length);

  const rows = useMemo(() => {
    const n = q.toLowerCase();
    let list = byType(db, type).filter(
      (e) =>
        (!n || e.name.toLowerCase().includes(n) || String(e.f.otherNames || "").toLowerCase().includes(n) || (Array.isArray(e.f.tags) && e.f.tags.some((t: string) => t.toLowerCase().includes(n))) || String(e.f.editor || "").toLowerCase().includes(n) || (e.code || "").toLowerCase().includes(n) || (e.f.hostname || "").toLowerCase().includes(n) || (e.f.technology || "").toLowerCase().includes(n)) &&
        Object.entries(filters).every(([k, v]) => !v || (Array.isArray(e.f[k]) ? e.f[k].includes(v) : e.f[k] === v)) &&
        (type !== "application" || !layer || e.f.layer === layer) &&
        (type !== "application" || !dir || (dir === "__none" ? !solutionDirections(db, e).length && !e.f.allCompany : dir === "__siege" ? siege.some((u) => solutionInUnit(db, e, u)) : solutionInUnit(db, e, dir))) &&
        (type !== "application" || !company || contractCompanies(e.f).includes(company) || (e.f.userEntities || []).includes(company)) &&
        (!tag || (Array.isArray(e.f.tags) && e.f.tags.includes(tag))) &&
        (!scope || dsiQueue || itScopeOf(e) === scope) &&
        (!myDirTab || solutionInUnit(db, e, myDir)) &&
        (!dsiQueue || dsiToDo(e).length > 0)
    );
    if (type === "process" || type === "actor") {
      // ordre hiérarchique
      const roots = list.filter((e) => !e.f.parent || !list.some((x) => x.id === e.f.parent));
      const out: (Entity & { depth: number })[] = [];
      const walk = (e: Entity, d: number) => {
        out.push({ ...e, depth: d });
        list.filter((c) => c.f.parent === e.id).forEach((c) => walk(c, d + 1));
      };
      roots.forEach((r) => walk(r, 0));
      return out;
    }
    return list.map((e) => ({ ...e, depth: 0 }));
  }, [db, type, q, filters, dir, company, scope, dsiQueue, tag, siege, layer, myDirTab, myDir]);
  const allTags = useMemo(() => [...new Set(byType(db, type).flatMap((e) => (Array.isArray(e.f.tags) ? e.f.tags : [])))].sort((a, b) => a.localeCompare(b, "fr")), [db]);
  const canGroup = type === "application" && !declarant && useStore.getState().canWrite("application");
  const upsertEnt = useStore((s) => s.upsertEntity);
  const notifyRef = useStore((s) => s.notify);
  const notify = notifyRef;

  const linkCount = (id: string) => db.relations.filter((r) => r.from === id || r.to === id).length;

  const exportCSV = () => {
    const keys = defs.map((d) => d.key);
    const esc = (v: any) => {
      const s = Array.isArray(v) ? v.map((x) => db.entities[x]?.name || x).join(" | ") : v === undefined ? "" : typeof v === "string" && db.entities[v] ? db.entities[v].name : String(v);
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [["id", "code", "nom", "description", ...defs.map((d) => d.label)].join(";"), ...rows.map((e) => [e.id, e.code || "", esc(e.name), esc(e.description), ...keys.map((k) => esc(e.f[k]))].join(";"))];
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `referentiel-${type}.csv`;
    a.click();
  };

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Référentiel SI</h1>
          <p className="muted">
            {declarant
              ? "Les outils utilisés chez Dyneff. Filtrez sur votre direction, complétez les fiches existantes et ajoutez ceux qui manquent : la DSI relit chaque modification."
              : "Source de vérité : chaque objet est saisi une fois, puis réutilisé dans toutes les vues et tous les schémas."}
          </p>
        </div>
        <div className="row gap-s">
          {canWrite(type) && canWrite("validate") && (
            <Btn icon="Upload" onClick={() => setImportOpen(true)}>
              Importer (Excel/CSV)
            </Btn>
          )}
          <Btn icon="Download" onClick={exportCSV}>
            Exporter
          </Btn>
          {type === "application" && !declarant && (
            <Btn icon="FileDown" title="Pour l'audit : en service par direction, arrivées et arrêts de l'année ; à imprimer ou enregistrer en PDF" onClick={() => openInventory(db, new Date().getFullYear()) || useStore.getState().notify("Autorisez l'ouverture de fenêtres pour ce site", "warn")}>
              Inventaire de l'année
            </Btn>
          )}
          {canWrite(type) && type === "application" && (
            <Btn icon="ListPlus" title="Coller une liste de noms d'outils : une fiche par ligne" onClick={() => setBulk(true)}>
              Déclarer en liste
            </Btn>
          )}
          {canWrite(type) && (
            <Btn kind="primary" icon="Plus" onClick={() => (window as any).__create(type)}>
              {type === "application" ? "Ajouter une solution" : TYPES[type].label}
            </Btn>
          )}
        </div>
      </div>
      {questions.length > 0 && (
        <div className="card mb">
          <div className="group-t">
            Questions de la DSI <Badge color="#b45309">{questions.length}</Badge>
          </div>
          <ul className="alerts">
            {questions.map((e) => (
              <QuestionItem key={e.id} e={e} />
            ))}
          </ul>
        </div>
      )}
      {order.length > 1 && <div className="typetabs">
        {order.map((t) => (
          <button key={t} className={t === type ? "on" : ""} onClick={() => (go("referentiel", { type: t }), setFilters({}))} style={t === type ? { borderColor: TYPES[t].color, color: TYPES[t].color } : undefined}>
            <Icon name={TYPES[t].icon} size={15} />
            {TYPES[t].plural}
            <span className="cnt">{byType(db, t).length}</span>
          </button>
        ))}
      </div>}
      {type === "application" && declarant && (
        <div className="subtabs" role="tablist" aria-label="Classement des solutions">
          <button
            role="tab"
            aria-selected={myDirTab}
            className={myDirTab ? "on" : ""}
            disabled={!myDir}
            title={myDir ? undefined : "Choisissez votre direction sur l'accueil"}
            onClick={() => go("referentiel", { type: "application" })}
          >
            {myDir ? `Ma direction : ${db.entities[myDir].name}` : "Ma direction"}
            <span className="cnt">{myDir ? appsAll.filter((e) => solutionInUnit(db, e, myDir)).length : 0}</span>
          </button>
          <button role="tab" aria-selected={!myDirTab} className={!myDirTab ? "on" : ""} onClick={() => go("referentiel", { type: "application", vue: "tout" })}>
            Toutes
            <span className="cnt">{appsAll.length}</span>
          </button>
        </div>
      )}
      {type === "application" && !declarant && (
        <div className="subtabs" role="tablist" aria-label="Classement des solutions">
          {([["", "Solution métier", "Solutions métier"], ["it", "Outil IT (DSI)", "Outils IT (DSI)"], ["tout", "", "Toutes"]] as const).map(([v, val, label]) => (
            <button key={v} role="tab" aria-selected={!dsiQueue && (params.vue || "") === v} className={!dsiQueue && (params.vue || "") === v ? "on" : ""} onClick={() => go("referentiel", { type: "application", ...(v ? { vue: v } : {}) })}>
              {label}
              <span className="cnt">{val ? scopeCount(val) : appsAll.length}</span>
            </button>
          ))}
          {!declarant && (
            <button role="tab" aria-selected={dsiQueue} className={dsiQueue ? "on" : ""} title="Fiches de la collecte dont l'hébergement, la sécurité ou le PRA ne sont pas renseignés" onClick={() => go("referentiel", { type: "application", dsi: "1" })}>
              À compléter par la DSI
              <span className="cnt">{queueCount}</span>
            </button>
          )}
        </div>
      )}
      <div className="toolbar">
        <div className="input-icon">
          <Icon name="Search" size={15} />
          <input placeholder={`Filtrer ${TYPES[type].plural.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {type === "application" && (
          <select value={dir} onChange={(e) => setDir(e.target.value)} title="Direction propriétaire ou utilisatrice">
            <option value="">Direction : toutes</option>
            <option value="__siege">Dyneff siège (sans les filiales)</option>
            {dirs.map((d) => (
              <option key={d.id} value={d.id}>
                {"\u00a0\u00a0\u00a0\u00a0".repeat(d.depth)}
                {d.name}
              </option>
            ))}
            <option value="__none">Sans direction renseignée</option>
          </select>
        )}
        {type === "application" && (
          <select value={layer} onChange={(e) => setLayer(e.target.value)} title="Place dans l'activité : gestion, finance, outils techniques…">
            <option value="">Activité : toutes</option>
            {VALUE_LAYERS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        )}
        {type === "application" && companies.length > 0 && (
          <select value={company} onChange={(e) => setCompany(e.target.value)} title="Société du groupe titulaire du contrat ou utilisatrice">
            <option value="">Société : toutes</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        {allTags.length > 0 && (
          <select value={tag} onChange={(e) => setTag(e.target.value)} title="Étiquette">
            <option value="">Étiquette : toutes</option>
            {allTags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        )}
        {filterable.map((d) => (
          <select key={d.key} value={filters[d.key] || ""} onChange={(e) => setFilters((f) => ({ ...f, [d.key]: e.target.value }))}>
            <option value="">{d.label} : tous</option>
            {d.options?.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        ))}
        <span className="grow" />
        <span className="muted small">{rows.length} élément(s)</span>
      </div>
      {canGroup && picked.length > 0 && (
        <div className="bulk-bar">
          <b>{picked.length} fiche(s) cochée(s)</b>
          <Btn small kind="primary" icon="FolderTree" onClick={() => setGrouping(true)}>
            Regrouper sous une solution
          </Btn>
          <Btn small icon="Ungroup" onClick={() => (picked.forEach((id) => db.entities[id] && upsertEnt({ ...db.entities[id], f: { ...db.entities[id].f, parentSolution: undefined } })), notify("Fiches retirées de leur groupe"), setPicked([]))}>
            Retirer du groupe
          </Btn>
          <Btn small onClick={() => setPicked([])}>Décocher</Btn>
        </div>
      )}
      {grouping && <GroupModal ids={picked} onClose={() => setGrouping(false)} onDone={() => (setGrouping(false), setPicked([]))} />}
      <div className="card">
        {rows.length === 0 ? (
          <Empty title="Aucun élément" icon={TYPES[type].icon}>
            Créez un premier objet ou importez un fichier.
          </Empty>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                {canGroup && <th style={{ width: 32 }} aria-label="Cocher" />}
                <th>Nom</th>
                {cols.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
                {type === "application" && !declarant && <th style={{ width: 100 }}>Coût / mois</th>}
                {type === "application" && <th style={{ width: 120 }}>{declarant ? "L'essentiel" : "Complétude"}</th>}
                <th style={{ width: 60 }}>Liens</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const comp = type === "application" ? appCompleteness(db, e) : null;
                return (
                  <tr key={e.id} onClick={() => openEntity(e.id)} className="clickable">
                    {canGroup && (
                      <td onClick={(ev) => ev.stopPropagation()}>
                        <input type="checkbox" aria-label={`Cocher ${e.name}`} checked={picked.includes(e.id)} onChange={(ev) => setPicked((p) => (ev.target.checked ? [...p, e.id] : p.filter((x) => x !== e.id)))} />
                      </td>
                    )}
                    <td>
                      <div className="row gap-s" style={{ paddingLeft: e.depth * 18 }}>
                        {e.depth > 0 && <span className="muted">└</span>}
                        <div>
                          <div className="cell-name">
                            {e.name}
                            {e.source === "découverte" && <Badge color="#7c3aed">découvert</Badge>}
                            {isPending(e) && <Badge color="#b45309">à valider</Badge>}
                            {e.type === "application" && e.f.allCompany && <Badge color="#0e7490" title="Utilisé par tous les salariés : rien à ajouter pour votre direction">toute l'entreprise</Badge>}
                            {needsReview(e) && !declarant && <Badge color={e.f.review === "Question" ? "#7c3aed" : "#0e7490"}>{e.f.review === "Question" ? "question posée" : "à revoir"}</Badge>}
                            {e.f.parentSolution && db.entities[e.f.parentSolution] && <span className="muted small"> · module de {db.entities[e.f.parentSolution].name}</span>}
                          </div>
                          {dsiQueue && <div className="small" style={{ color: "#b45309" }}>Manque : {dsiToDo(e).join(", ")}</div>}
                          {((type !== "application" && e.code) || e.f.hostname) && <div className="muted small mono">{type !== "application" && e.code ? e.code : e.f.hostname}</div>}
                        </div>
                      </div>
                    </td>
                    {cols.map((c) => (
                      <td key={c.key}>{fmtValue(c, e.f[c.key], db)}</td>
                    ))}
                    {type === "application" && !declarant && <td className="num">{monthlyCost(e.f) > 0 ? euro(monthlyCost(e.f)) : <span className="muted">—</span>}</td>}
                    {comp && declarant && (() => {
                      const es = essentials(e.f, e.name);
                      return <td title={es.ok ? "Identification, coût et solution de repli renseignés" : "Il manque : " + es.missing.join(", ")}>{es.ok ? <Badge color="#018752">complété</Badge> : <span className="small muted">manque {es.missing.length}</span>}</td>;
                    })()}
                    {comp && !declarant && (
                      <td title={comp.missing.length ? "Manque : " + comp.missing.join(", ") : "Fiche complète"}>
                        <div className="row gap-s">
                          <Bar value={comp.score} color={comp.score >= 80 ? "#018752" : comp.score >= 50 ? "#d97706" : "#EF3125"} />
                          <span className="small">{comp.score}%</span>
                        </div>
                      </td>
                    )}
                    <td className="muted">{linkCount(e.id)}</td>
                    <td style={{ width: 40 }}>
                      <MoreMenu e={e} small />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {importOpen && <ImportModal type={type} onClose={() => setImportOpen(false)} />}
      {bulk && <BulkDeclare onClose={() => setBulk(false)} />}
    </div>
  );
}

export function QuestionItem({ e }: { e: Entity }) {
  const answer = useStore((s) => s.answerQuestion);
  const notify = useStore((s) => s.notify);
  const [text, setText] = useState("");
  return (
    <li>
      <Icon name="MessageCircleQuestion" style={{ color: "#7c3aed" }} />
      <div className="grow stack-s">
        <div>
          <button className="link-plain" onClick={() => openEntity(e.id)}>
            <b>{e.name}</b>
          </button>
          <span className="muted small"> · {e.f.dsiQuestionBy || "la DSI"} demande :</span>
        </div>
        <div className="quote">{e.f.dsiQuestion}</div>
        <div className="row gap-s">
          <input className="grow" placeholder="Votre réponse…" value={text} onChange={(ev) => setText(ev.target.value)} onKeyDown={(ev) => ev.key === "Enter" && text.trim() && (answer(e.id, text.trim()), notify("Réponse envoyée à la DSI"), setText(""))} />
          <Btn small kind="primary" icon="Send" disabled={!text.trim()} onClick={() => (answer(e.id, text.trim()), notify("Réponse envoyée à la DSI"), setText(""))}>
            Répondre
          </Btn>
        </div>
      </div>
    </li>
  );
}

export function ImportModal({ type, onClose, sample }: { type: EntityType; onClose: () => void; sample?: string }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const log = useStore((s) => s.log);
  const notify = useStore((s) => s.notify);
  const defs = fieldsFor(type, db.customFields[type]).filter((d) => !["ref", "refs"].includes(d.type));
  const [text, setText] = useState(sample ?? (type === "application" ? "Nom;Statut;Criticité;Hébergement\nGestion des badges;En production;Faible;On-premise\nPlanning chauffeurs;En production;Moyenne;SaaS" : ""));
  const parsed = useMemo(() => parseCSV(text), [text]);
  const guess = (h: string) => {
    const n = h.toLowerCase();
    if (/^(nom|name|libell)/.test(n)) return "__name";
    if (/^code/.test(n)) return "__code";
    if (/desc/.test(n)) return "__description";
    return defs.find((d) => d.label.toLowerCase() === n || d.key.toLowerCase() === n)?.key || "";
  };
  const [map, setMap] = useState<Record<string, string>>({});
  const mapping = Object.fromEntries(parsed.headers.map((h) => [h, map[h] ?? guess(h)]));
  const doImport = () => {
    let n = 0, upd = 0;
    for (const row of parsed.rows) {
      const name = Object.entries(mapping).find(([, k]) => k === "__name")?.[0];
      if (!name || !row[name]) continue;
      const f: Record<string, any> = {};
      let code: string | undefined, description: string | undefined;
      for (const [h, k] of Object.entries(mapping)) {
        if (!k || !row[h]) continue;
        if (k === "__code") code = row[h].toUpperCase();
        else if (k === "__description") description = row[h];
        else if (k !== "__name") {
          const d = defs.find((x) => x.key === k)!;
          f[k] = d.type === "number" ? Number(row[h].replace(",", ".")) : d.type === "bool" ? /^(oui|yes|true|1|x)$/i.test(row[h]) : d.type === "multiselect" ? row[h].split(/\s*[|,]\s*/).filter(Boolean) : row[h];
        }
      }
      const existing = Object.values(db.entities).find((e) => e.type === type && ((code && e.code === code) || e.name.toLowerCase() === row[name].toLowerCase()));
      upsert({ id: existing?.id, type, name: row[name], code: code || existing?.code, description: description || existing?.description, f: { ...(existing?.f || {}), ...f }, source: existing?.source || "import" }, { silent: true });
      existing ? upd++ : n++;
    }
    log({ action: "import", target: `Import ${TYPES[type].plural}`, detail: `${n} créé(s), ${upd} mis à jour` });
    notify(`${n} créé(s), ${upd} mis à jour (rapprochement par code ou nom)`);
    onClose();
  };
  return (
    <Modal
      wide
      title={`Importer des ${TYPES[type].plural.toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          <span className="muted small grow">Les objets existants (même code ou même nom) sont mis à jour, jamais dupliqués.</span>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Upload" disabled={!parsed.rows.length} onClick={doImport}>
            Importer {parsed.rows.length} ligne(s)
          </Btn>
        </>
      }
    >
      <div className="stack">
        <label>
          Collez le contenu d'un export Excel (CSV, séparateur « ; » ou « , ») ou choisissez un fichier
          <input type="file" accept=".csv,.txt" onChange={async (e) => e.target.files?.[0] && setText(await e.target.files[0].text())} />
        </label>
        <textarea rows={6} className="mono" value={text} onChange={(e) => setText(e.target.value)} />
        {parsed.headers.length > 0 && (
          <div>
            <div className="group-t">Correspondance des colonnes</div>
            <div className="map-grid">
              {parsed.headers.map((h) => (
                <React.Fragment key={h}>
                  <span className="mono small">{h}</span>
                  <Icon name="ArrowRight" size={14} />
                  <select value={mapping[h]} onChange={(e) => setMap((m) => ({ ...m, [h]: e.target.value }))}>
                    <option value="">(ignorer)</option>
                    <option value="__name">Nom</option>
                    <option value="__code">Code</option>
                    <option value="__description">Description</option>
                    {defs.map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Point 93 : regrouper des fiches sous une solution mère (SharePoint, Excel de production, AS400…) */
function GroupModal({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const [parent, setParent] = useState<string | undefined>();
  const [newName, setNewName] = useState("");
  const apply = () => {
    let pid = parent;
    if (!pid && newName.trim()) pid = upsert({ type: "application", name: newName.trim(), f: { status: "En production", solutionType: ["Brique technique ou traitement automatique"] } }).id;
    if (!pid) return;
    let n = 0;
    for (const id of ids) if (id !== pid && db.entities[id]) (upsert({ ...db.entities[id], f: { ...db.entities[id].f, parentSolution: pid } }), n++);
    notify(`${n} fiche(s) regroupée(s) sous « ${db.entities[pid]?.name || newName.trim()} »`);
    onDone();
  };
  return (
    <Modal title={`Regrouper ${ids.length} fiche(s)`} onClose={onClose}>
      <div className="stack">
        <p className="muted small">Les fiches deviennent des modules de la solution choisie : elles restent chacune une fiche, avec ses utilisateurs et son coût, et la solution mère les rassemble dans le référentiel et les cartes.</p>
        <label className="field">
          <span className="lbl">Solution mère existante</span>
          <EntityPicker value={parent} onChange={(v: string) => setParent(v)} types={["application"]} exclude={ids} placeholder="Ex. SharePoint, Excel de production, AS400…" />
        </label>
        {!parent && (
          <label className="field">
            <span className="lbl">ou nouvelle solution mère</span>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex. SharePoint" />
          </label>
        )}
        <div className="row gap-s" style={{ justifyContent: "flex-end" }}>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Check" disabled={!parent && !newName.trim()} onClick={apply}>
            Regrouper
          </Btn>
        </div>
      </div>
    </Modal>
  );
}
