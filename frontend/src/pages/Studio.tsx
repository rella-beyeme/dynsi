import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEMO } from "../api";
import { Excalidraw, convertToExcalidrawElements, exportScene, viewportCoordsToSceneCoords, MainMenu } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { uid, useStore } from "../model/store";
import type { Diagram, DiagramRevision, Entity, EntityType } from "../model/types";
import { TYPES } from "../model/schema";
import { FONT, buildView, nodeSkeleton, sub, viewToSkeleton, wrapLabel } from "../model/graph";
import { similarity } from "../model/discovery";
import { Badge, Btn, Empty, EntityLink, Icon, Modal, fmtDate, openEntity } from "../ui/kit";
import { go } from "../ui/nav";
import { api } from "../api";
import type { DiagramAccess, DiagramKind } from "../model/types";
import { KIND_ICON, KIND_LABEL, canEditDiagram, seesInfra, shareSummary } from "../model/diagrams";
import { ShareModal } from "../ui/ShareModal";
import { DYNEFF_LIBRARY, drawioToSkeleton } from "../model/drawioImport";
import { InfraEditor } from "./InfraEditor";
import { ATLAS_TAG, AtlasImport } from "./AtlasImport";
import { emptyGraph, siteOf } from "../model/infraPlan";
import { AGENCE, STATION } from "../model/atlasModels";
import { clonePlan, fromSiteEquipment } from "../model/infraNet";

// Polices Excalidraw servies localement (aucun appel CDN)
(window as any).EXCALIDRAW_ASSET_PATH = DEMO ? new URL("./", location.href).href : location.origin + "/";

const live = (els: readonly any[]) => els.filter((e) => !e.isDeleted);
/** Cadre la vue (API viewport d'Excalidraw ≥ 0.18 master).
 *  « scale-down » : on dézoome pour tout voir, mais jamais au-delà de 100 % (un petit schéma ne s'ouvre plus à 363 %). */
function fitView(api: any, els?: readonly any[], opts: { animate?: boolean; fit?: "contain" | "none" | "scale-down" } = {}) {
  const target = els && els.length ? els : live(api.getSceneElements());
  if (!target.length) return;
  try {
    api.setViewport({ target, fit: opts.fit || "scale-down", animation: !!opts.animate });
  } catch {
    /* ancienne API */
    api.scrollToContent?.(target, { fitToContent: opts.fit !== "none", animate: opts.animate, maxZoom: 1 });
  }
}
const linkedIds = (els: readonly any[]) => [...new Set(live(els).map((e) => e.customData?.refId).filter(Boolean))] as string[];

export default function Studio({ params }: { params: Record<string, string> }) {
  const db = useStore((s) => s.db);
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const reload = useStore((s) => s.diagramReload);
  useStore((s) => s.db.currentUser);
  const mine = useStore((s) => s.myDiagrams)();

  // Schéma d'exemple au premier lancement (démonstration)
  useEffect(() => {
    if (DEMO && db.diagrams.every((d) => d.id.startsWith("dgm-modele-")) && (db.entities["pro-vente"] || db.entities["pro-fact-fourn"])) {
      const focus = db.entities["pro-fact-fourn"] ? "pro-fact-fourn" : "pro-vente";
      const v = buildView(db, { mode: "urbanisation", focusId: focus, layers: ["process", "application", "infra"] });
      upsertDiagram({ id: "dgm-exemple", name: `Outillage – ${db.entities[focus].name}`, description: "Généré depuis la vue d'urbanisation", elements: [], updatedAt: new Date().toISOString(), updatedBy: db.currentUser, revisions: [], pendingSkeleton: viewToSkeleton(v) } as any);
    }
  }, []);

  const [creating, setCreating] = useState(false);
  const [atlas, setAtlas] = useState(false);
  const current = mine.find((d) => d.id === params.id) || (params.id ? undefined : mine[0]);
  const canDraw = useStore((s) => s.canWrite("diagram"));
  // Lien direct vers un schéma qui n'est pas partagé avec la personne (point 61)
  if (params.id && !current)
    return (
      <div className="studio">
        <DiagramList currentId="" onNew={() => setCreating(true)} onAtlas={() => setAtlas(true)} />
        <NoAccess id={params.id} />
        {creating && <NewDiagram onClose={() => setCreating(false)} />}
        {atlas && <AtlasImport onClose={() => setAtlas(false)} />}
      </div>
    );
  if (!current)
    return (
      <div className="studio">
        <div className="grow">
          <Empty icon="PenTool" title="Aucun schéma pour l'instant">
            Un schéma est privé : vous seul le voyez, jusqu'à ce que vous le partagiez. Partez d'une page vierge, ou ouvrez une vue de « Cartographie » en schéma pour garder chaque forme reliée au référentiel.
            {canDraw && (
              <div className="mt-m">
                <Btn kind="primary" icon="Plus" onClick={() => setCreating(true)}>
                  Nouveau schéma
                </Btn>
              </div>
            )}
          </Empty>
        </div>
        {creating && <NewDiagram onClose={() => setCreating(false)} />}
        {atlas && <AtlasImport onClose={() => setAtlas(false)} />}
      </div>
    );
  return (
    <div className="studio">
      <DiagramList currentId={current.id} onNew={() => setCreating(true)} onAtlas={() => setAtlas(true)} />
      {(current.kind || "applicatif") === "infrastructure" ? <InfraEditor key={current.id} diagram={current} /> : <Editor key={`${current.id}:${reload[current.id] || 0}`} diagram={current} />}
      {creating && <NewDiagram onClose={() => setCreating(false)} />}
        {atlas && <AtlasImport onClose={() => setAtlas(false)} />}
    </div>
  );
}

/** Lien direct sans accès : on dit à qui demander (point 61) */
function NoAccess({ id }: { id: string }) {
  const [owner, setOwner] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (DEMO) return setMissing(true);
    api.get(`/api/diagrams/${encodeURIComponent(id)}/owner`).then((r: any) => setOwner(r.ownerName), () => setMissing(true));
  }, [id]);
  return (
    <div className="grow">
      <Empty icon="Lock" title={missing ? "Ce schéma n'existe pas ou n'est pas partagé avec vous" : "Ce schéma n'est pas partagé avec vous"}>
        {owner ? (
          <>
            Demandez l'accès à son auteur : <b>{owner}</b>. Il pourra le partager avec vous en consultation ou en modification.
          </>
        ) : missing ? (
          "Demandez l'accès à son auteur, ou vérifiez le lien."
        ) : (
          "Recherche de son auteur…"
        )}
      </Empty>
    </div>
  );
}

/** Choix du type à la création (point 65) */
function NewDiagram({ onClose }: { onClose: () => void }) {
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const db = useStore((s) => s.db);
  const role = useStore((s) => s.role)();
  const scopes = useStore((s) => s.scopes)();
  const infraOk = seesInfra(role, scopes);
  const [kind, setKind] = useState<DiagramKind>("applicatif");
  const [view, setView] = useState<"logique" | "physique">("logique");
  const [name, setName] = useState("");
  const [site, setSite] = useState("");
  const [startFrom, setStartFrom] = useState<"vide" | "agence" | "station" | "site">("vide");
  const sites = useMemo(() => Object.values(db.entities).filter((e) => e.type === "site").sort((a, b) => a.name.localeCompare(b.name, "fr")), [db.entities]);
  const create = () => {
    if (kind === "infrastructure" && !site) return;
    const id = uid("dgm");
    const siteName = db.entities[site]?.name;
    upsertDiagram({ id, name: name.trim() || (kind === "applicatif" ? "Nouveau schéma applicatif" : `Plan ${view} : ${siteName}`), kind, infraView: kind === "infrastructure" ? view : undefined, site: kind === "infrastructure" ? site : undefined, ...(kind === "infrastructure" ? { graph: startFrom === "agence" ? clonePlan(AGENCE) : startFrom === "station" ? clonePlan(STATION) : startFrom === "site" ? fromSiteEquipment(db, site) : emptyGraph() } : {}), elements: [], updatedAt: new Date().toISOString(), updatedBy: db.currentUser, revisions: [] });
    onClose();
    go("studio", { id });
  };
  return (
    <Modal title="Nouveau schéma" onClose={onClose}>
      <div className="stack">
        <label className="field">
          <span className="lbl">Nom</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Facturation fournisseurs, Réseau de Montpellier" />
        </label>
        <div className="kind-pick" role="radiogroup" aria-label="Type de schéma">
          <button role="radio" aria-checked={kind === "applicatif"} className={kind === "applicatif" ? "on" : ""} onClick={() => setKind("applicatif")}>
            <Icon name="Workflow" />
            <b>Schéma applicatif</b>
            <span className="muted small">Les solutions, leurs échanges et leurs dépendances, reliés au référentiel.</span>
          </button>
          <button role="radio" aria-checked={kind === "infrastructure"} disabled={!infraOk} className={kind === "infrastructure" ? "on" : ""} onClick={() => setKind("infrastructure")} title={infraOk ? undefined : "Réservé aux personnes qui ont accès à la page Infrastructure"}>
            <Icon name="Network" />
            <b>Schéma d'infrastructure</b>
            <span className="muted small">{infraOk ? "Sites, équipements, liaisons et adressage." : "Réservé aux personnes qui ont accès à la page Infrastructure."}</span>
          </button>
        </div>
        {kind === "infrastructure" && (
          <label className="field">
            <span className="lbl">Site dont c'est le plan</span>
            <select value={site} onChange={(e) => setSite(e.target.value)} aria-label="Site">
              <option value="">Choisir un site</option>
              {sites.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            {!sites.length && <span className="muted small">Aucun site dans le référentiel : créez d'abord la fiche du site (Référentiel SI, onglet Sites).</span>}
          </label>
        )}
        {kind === "infrastructure" && (
          <>
            <div className="lbl small">Vue</div>
            <div className="nd-cards" role="radiogroup" aria-label="Vue">
              {(
                [
                  ["logique", "GitFork", "Logique", "Qui est relié à quoi : accès, pare-feu, commutateurs, VLAN, adresses."],
                  ["physique", "Server", "Physique", "Où sont les équipements : étages, baies, câbles sortants."],
                ] as const
              ).map(([v, icon, t, d]) => (
                <button key={v} role="radio" aria-checked={view === v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
                  <Icon name={icon} />
                  <b>{t}</b>
                  <span className="muted small">{d}</span>
                </button>
              ))}
            </div>
            <div className="lbl small">Point de départ</div>
            <div className="nd-cards four" role="radiogroup" aria-label="Point de départ">
              {(
                [
                  ["agence", "Store", "Plan type agence", "Le modèle de Valentin : à adapter au site."],
                  ["station", "Fuel", "Plan type station-service", "Le modèle de Valentin : à adapter au site."],
                  ["site", "ListChecks", "Les équipements du site", site ? `${Object.values(db.entities).filter((e) => e.type === "infra" && e.f.status !== "Décommissionné" && siteOf(db, e) === site).length} fiche(s) du référentiel posées sur le plan.` : "Les fiches du référentiel rattachées au site."],
                  ["vide", "Square", "Plan vide", "Vous posez tout vous-même."],
                ] as const
              ).map(([v, icon, t, d]) => (
                <button key={v} role="radio" aria-checked={startFrom === v} className={startFrom === v ? "on" : ""} onClick={() => setStartFrom(v)}>
                  <Icon name={icon} />
                  <b>{t}</b>
                  <span className="muted small">{d}</span>
                </button>
              ))}
            </div>
            {(startFrom === "agence" || startFrom === "station") && <p className="muted small">Les équipements du modèle deviendront des fiches du site à l'enregistrement du plan. Retirez ceux qui n'existent pas sur place.</p>}
          </>
        )}
        <p className="muted small">Le schéma est privé : vous seul le voyez. Vous pourrez ensuite le partager, en consultation ou en modification.</p>
        <div className="row gap-s" style={{ justifyContent: "flex-end" }}>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Plus" onClick={create} disabled={kind === "infrastructure" && !site}>
            Créer
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

function DiagramList({ currentId, onNew, onAtlas }: { currentId: string; onNew: () => void; onAtlas: () => void }) {
  const role = useStore((s) => s.role)();
  const scopes = useStore((s) => s.scopes)();
  const del = useStore((s) => s.deleteDiagram);
  const canDraw = useStore((s) => s.canWrite("diagram"));
  const all = useStore((s) => s.myDiagrams)();
  useStore((s) => s.db.diagrams);
  const [armed, setArmed] = useState<string>();
  const mine = all.filter((d) => d.access === "owner");
  const shared = all.filter((d) => d.access !== "owner");
  const item = (d: Diagram & { access: DiagramAccess }) => {
    const last = d.revisions[d.revisions.length - 1];
    const k = d.kind || "applicatif";
    return (
      <li key={d.id} className={d.id === currentId ? "on" : ""}>
        <button className="grow" onClick={() => go("studio", { id: d.id })}>
          <Icon name={KIND_ICON[k]} size={14} />
          <span className="grow">
            {d.name}
            <span className="muted small block">
              {d.access === "owner" ? ((d.shares || []).length ? "partagé" : "privé") : `de ${d.ownerName || d.owner || "?"} · ${d.access === "write" ? "modification" : "consultation"}`}
              {" · "}
              {last ? `v${last.n} ${last.status}` : (d.description || "").startsWith(ATLAS_TAG) ? "importé d'Atlas" : "aucune version"}
            </span>
          </span>
        </button>
        {d.id === currentId && d.access === "owner" && (
          <button className={`icon-btn sm ${armed === d.id ? "danger" : ""}`} title={armed === d.id ? "Cliquer à nouveau pour supprimer" : "Supprimer"} onClick={() => (armed === d.id ? (del(d.id), go("studio")) : setArmed(d.id))}>
            <Icon name={armed === d.id ? "Check" : "Trash2"} size={13} />
          </button>
        )}
      </li>
    );
  };
  return (
    <aside className="studio-list">
      {canDraw && (
        <Btn small kind="primary" icon="Plus" onClick={onNew}>
          Nouveau schéma
        </Btn>
      )}
      {canDraw && seesInfra(role, scopes) && (
        <Btn small icon="Upload" onClick={onAtlas}>
          Importer des plans Atlas
        </Btn>
      )}
      <div className="group-t mt-s">Mes schémas</div>
      {mine.length ? <ul>{mine.map(item)}</ul> : <p className="muted small">Aucun.</p>}
      <div className="group-t mt-s">Partagés avec moi</div>
      {shared.length ? <ul>{shared.map(item)}</ul> : <p className="muted small">Personne ne vous a encore partagé de schéma.</p>}
      <p className="muted small">Un schéma est privé : vous seul le voyez. « Partager » l'ouvre à des personnes, une direction ou un département, une équipe, ou tout le monde.</p>
    </aside>
  );
}

function Editor({ diagram }: { diagram: Diagram & { pendingSkeleton?: any[]; access?: DiagramAccess } }) {
  const db = useStore((s) => s.db);
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const upsert = useStore((s) => s.upsertEntity);
  const addRel = useStore((s) => s.addRelation);
  const log = useStore((s) => s.log);
  const notify = useStore((s) => s.notify);
  const [api, setApi] = useState<any>(null);
  const me = useStore((s) => s.username)();
  const isDsi = useStore((s) => s.isDsi)();
  // Propriétaire ou partagé en modification (points 59, 60)
  const canDraw = useStore((s) => s.canWrite("diagram")) && canEditDiagram(diagram.access);
  const [els, setEls] = useState<readonly any[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [saved, setSaved] = useState<"ok" | "pending">("ok");
  const [side, setSide] = useState<"objets" | "coherence">("objets");
  // Panneau « Référentiel · Cohérence » replié par défaut, à déplier (17 décembre) ; le choix est gardé dans le navigateur
  const [sideOpen, setSideOpenState] = useState<boolean>(() => {
    try {
      return localStorage.getItem("dynmapsi.studio.panneau") === "ouvert";
    } catch {
      return false;
    }
  });
  const setSideOpen = (v: boolean) => {
    setSideOpenState(v);
    try {
      localStorage.setItem("dynmapsi.studio.panneau", v ? "ouvert" : "replie");
    } catch {
      /* stockage indisponible */
    }
  };
  const [modal, setModal] = useState<null | "version" | "history" | "import" | "share">(null);
  const [name, setName] = useState(diagram.name);
  const wrap = useRef<HTMLDivElement>(null);
  const timer = useRef<any>();
  const diagRef = useRef(diagram);
  diagRef.current = diagram;

  const initial = useMemo(
    () => ({
      elements: diagram.elements,
      // Le meilleur de draw.io dans Excalidraw : trait net, connecteurs à angles droits, formes de la légende Dyneff
      appState: { viewBackgroundColor: "#ffffff", currentItemFontFamily: 2, currentItemRoughness: 0, currentItemArrowType: "elbow", currentItemRoundness: "sharp", gridModeEnabled: false },
      files: diagram.files || {},
      scrollToContent: true,
      libraryItems: DYNEFF_LIBRARY.map(([name, sk], i) => ({ id: `dyneff-${i}`, status: "published", name, created: 1, elements: convertToExcalidrawElements(sk as any) })),
    }),
    []
  );
  useEffect(() => setEls(initial.elements), []);

  /** Conversion d'une vue générée : après chargement des polices (mesure correcte des libellés). */
  const onApi = (a: any) => {
    setApi(a);
    (window as any).__excalidraw = a;
    const pend = diagRef.current.pendingSkeleton;
    (async () => {
      if (pend && !diagRef.current.elements.length) {
        await new Promise((r) => setTimeout(r, 120));
        try {
          await document.fonts.load('13px "Nunito"', "Aa");
        } catch {
          /* police indisponible : repli système */
        }
        const els = convertToExcalidrawElements(pend as any);
        a.updateScene({ elements: els });
        const { pendingSkeleton, ...rest } = diagRef.current as any;
        upsertDiagram({ ...rest, elements: els });
      }
      setTimeout(() => fitView(a), 120);
    })();
  };

  const canDrawRef = useRef(canDraw);
  canDrawRef.current = canDraw;
  const onChange = useCallback((elements: readonly any[], appState: any) => {
    const sel = Object.keys(appState.selectedElementIds || {}).filter((k) => appState.selectedElementIds[k]);
    setSelected((prev) => (prev.join() === sel.join() ? prev : sel));
    const sig = elements.map((e) => e.id + ":" + e.version).join("|");
    if ((onChange as any).last === sig) return;
    (onChange as any).last = sig;
    setEls(elements);
    if (!canDrawRef.current) return; // lecture seule : rien n'est enregistré
    setSaved("pending");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      upsertDiagram({ ...diagRef.current, elements: live(elements) as any[], updatedAt: new Date().toISOString(), updatedBy: useStore.getState().db.currentUser });
      setSaved("ok");
    }, 900);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  // ---------- Insertion d'objets du référentiel ----------
  const insert = (e: Entity, at?: { x: number; y: number }) => {
    if (!api) return;
    const st = api.getAppState();
    const pos = at || viewportCoordsToSceneCoords({ clientX: st.width / 2 + st.offsetLeft, clientY: st.height / 2 + st.offsetTop }, st);
    const sk = nodeSkeleton(e, pos.x - 105, pos.y - 29);
    sk.id = `ref-${e.id}-${Math.random().toString(36).slice(2, 6)}`;
    const add = convertToExcalidrawElements([sk] as any);
    api.updateScene({ elements: [...api.getSceneElements(), ...add] });
  };
  const insertEcosystem = (e: Entity) => {
    if (!api) return;
    const v = buildView(db, { mode: "ecosysteme", focusId: e.id, depth: 1, layers: ["process", "application", "infra", "data"] });
    const st = api.getAppState();
    const pos = viewportCoordsToSceneCoords({ clientX: st.offsetLeft + 80, clientY: st.offsetTop + 80 }, st);
    const add = convertToExcalidrawElements(viewToSkeleton(v, pos.x, pos.y) as any);
    api.updateScene({ elements: [...api.getSceneElements(), ...add] });
    fitView(api, add, { animate: true });
  };
  const onDrop = (ev: React.DragEvent) => {
    const id = ev.dataTransfer.getData("text/x-ref");
    if (!id || !api) return;
    ev.preventDefault();
    const e = db.entities[id];
    if (e) insert(e, viewportCoordsToSceneCoords({ clientX: ev.clientX, clientY: ev.clientY }, api.getAppState()));
  };

  // ---------- Cohérence dessin ↔ référentiel ----------
  const check = useMemo(() => {
    const L = live(els);
    const byId = new Map(L.map((e) => [e.id, e]));
    const shapes = L.filter((e) => e.customData?.refId && e.type !== "arrow");
    const missing = shapes.filter((s) => !db.entities[s.customData.refId]);
    const stale = shapes.filter((s) => {
      const ent = db.entities[s.customData.refId];
      if (!ent) return false;
      const txt = L.find((t) => t.type === "text" && t.containerId === s.id);
      return txt && !String(txt.originalText || txt.text).replace(/\s+/g, " ").startsWith(ent.name.replace(/\s+/g, " "));
    });
    const known = new Set<string>();
    for (const r of db.relations) known.add(`${r.from}>${r.to}`), known.add(`${r.to}>${r.from}`);
    for (const f of Object.values(db.entities)) if (f.type === "flow") known.add(`${f.f.source}>${f.f.target}`), known.add(`${f.f.target}>${f.f.source}`);
    for (const p of Object.values(db.entities)) if (p.f.parent) known.add(`${p.id}>${p.f.parent}`), known.add(`${p.f.parent}>${p.id}`);
    for (const p of Object.values(db.entities)) if (p.type === "process" && p.f.next) known.add(`${p.id}>${p.f.next}`), known.add(`${p.f.next}>${p.id}`);
    const undocumented = L.filter((a) => a.type === "arrow" && a.startBinding && a.endBinding)
      .map((a) => ({ a, s: byId.get(a.startBinding.elementId)?.customData?.refId, t: byId.get(a.endBinding.elementId)?.customData?.refId }))
      .filter((x) => x.s && x.t && db.entities[x.s] && db.entities[x.t] && !known.has(`${x.s}>${x.t}`));
    const unlinked = L.filter((e) => ["rectangle", "ellipse", "diamond"].includes(e.type) && !e.customData?.refId && L.some((t) => t.type === "text" && t.containerId === e.id));
    return { shapes, missing, stale, undocumented, unlinked, linked: linkedIds(L) };
  }, [els, db.entities, db.relations]);

  const syncLabels = () => {
    if (!api) return;
    const L = api.getSceneElements();
    const updated = L.map((t: any) => {
      if (t.type !== "text" || !t.containerId) return t;
      const c = L.find((x: any) => x.id === t.containerId);
      const ent = c?.customData?.refId && db.entities[c.customData.refId];
      if (!ent) return t;
      const label = `${wrapLabel(ent.name)}\n${sub(ent)}`;
      if (t.originalText === label) return t;
      return { ...t, text: label, originalText: label, version: t.version + 1, versionNonce: Math.floor(Math.random() * 1e9) };
    });
    api.updateScene({ elements: updated });
    notify("Libellés synchronisés avec le référentiel");
  };
  const autoLink = () => {
    if (!api) return;
    const L = api.getSceneElements();
    let n = 0;
    const ents = Object.values(db.entities).filter((e) => e.type !== "flow" && e.type !== "risk");
    const updated = L.map((s: any) => {
      if (s.customData?.refId || !["rectangle", "ellipse", "diamond"].includes(s.type)) return s;
      const t = L.find((x: any) => x.type === "text" && x.containerId === s.id);
      if (!t) return s;
      const label = String(t.originalText || t.text).replace(/\s+/g, " ");
      const toks = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 1);
      const lt = toks(label);
      const best = ents
        .map((e) => {
          const et = toks(e.name);
          const cover = lt.length ? lt.filter((w) => et.includes(w)).length / lt.length : 0;
          const base = Math.max(similarity(label, e.name), e.code ? similarity(label, e.code) : 0, cover * 0.9);
          return { e, sc: base + (e.type === "application" ? 0.05 : 0) - Math.min(0.1, Math.abs(et.length - lt.length) * 0.02) };
        })
        .sort((a, b) => b.sc - a.sc)[0];
      if (best && best.sc >= 0.62) {
        n++;
        return { ...s, customData: { refId: best.e.id, refType: best.e.type }, version: s.version + 1 };
      }
      return s;
    });
    api.updateScene({ elements: updated });
    notify(n ? `${n} forme(s) rattachée(s) au référentiel` : "Aucune correspondance suffisante trouvée", n ? "ok" : "warn");
  };
  const createFromArrow = (s: string, t: string, kind: "flow" | "depends") => {
    const a = db.entities[s], b = db.entities[t];
    if (kind === "depends") {
      // Deux étapes de processus : la flèche dit « puis » (étape suivante)
      if (a.type === "process" && b.type === "process") {
        if (a.f.next && a.f.next !== t) notify(`« ${a.name} » était suivie de « ${db.entities[a.f.next]?.name} » : remplacé`, "warn");
        upsert({ ...a, f: { ...a.f, next: t } });
        return notify(`Lien ajouté : « ${a.name} », puis « ${b.name} »`);
      }
      if (a.type === "application" && (b.type === "application" || b.type === "infra")) addRel("depends_on", s, t);
      else if (a.type === "application" && b.type === "process") addRel("supports", s, t);
      else if ((a.type === "application" || a.type === "infra") && b.type === "infra") addRel("hosted_on", s, t);
      else return notify("Ce type de lien n'est pas prévu entre ces objets", "warn");
      notify("Lien ajouté au référentiel");
    } else {
      upsert({ type: "flow", name: `${a.name} → ${b.name}`, f: { source: s, target: t, status: "Actif", qualified: false, data: [] }, source: "manuel" });
      notify("Flux créé — pensez à qualifier les données transportées", "warn");
    }
  };

  // ---------- Versions ----------
  const createVersion = (comment: string, status: DiagramRevision["status"]) => {
    const L = live(api ? api.getSceneElements() : els);
    const prev = diagram.revisions[diagram.revisions.length - 1];
    const rev: DiagramRevision = { n: (prev?.n || 0) + 1, at: new Date().toISOString(), by: db.currentUser, comment, status, elements: structuredClone(L) as any[], linkedIds: linkedIds(L), sourceRevision: prev?.n };
    upsertDiagram({ ...diagram, name, elements: L as any[], revisions: [...diagram.revisions, rev] });
    log({ action: status === "Validée" ? "validation" : "création", target: `${name} v${rev.n}`, targetType: "schéma", targetId: diagram.id, detail: comment });
    notify(`Version ${rev.n} enregistrée (${status})`);
    setModal(null);
  };
  const restore = (r: DiagramRevision) => {
    if (!api) return;
    api.updateScene({ elements: structuredClone(r.elements) });
    fitView(api);
    log({ action: "modification", target: `${name}`, targetType: "schéma", targetId: diagram.id, detail: `Copie de travail restaurée depuis v${r.n} (historique conservé)` });
    notify(`Copie de travail restaurée depuis la v${r.n} — l'historique est conservé`);
    setModal(null);
  };
  const setRevStatus = (n: number, status: DiagramRevision["status"]) => {
    upsertDiagram({ ...diagram, revisions: diagram.revisions.map((r) => (r.n === n ? { ...r, status } : r)) });
    log({ action: status === "Validée" ? "validation" : "modification", target: `${name} v${n}`, targetType: "schéma", targetId: diagram.id, detail: `Statut → ${status}` });
  };

  // ---------- Exports ----------
  const exportPng = async () => {
    if (!api) return;
    const blob = await exportScene({ type: "png", data: { elements: live(api.getSceneElements()), appState: { viewBackgroundColor: "#ffffff" } as any, files: api.getFiles() } as any, config: { padding: 24, canvasBackgroundColor: "#ffffff", scale: 2 } as any });
    download(blob, `${name}.png`);
  };
  const exportSvg = async () => {
    if (!api) return;
    const svg = await exportScene({ type: "svg", data: { elements: live(api.getSceneElements()), appState: { viewBackgroundColor: "#ffffff" } as any, files: api.getFiles() } as any, config: { padding: 24 } as any });
    download(new Blob([svg.outerHTML], { type: "image/svg+xml" }), `${name}.svg`);
  };
  const exportJson = () => {
    const data = { type: "excalidraw", version: 2, source: "DynMapSI", elements: live(api?.getSceneElements() || els), appState: { viewBackgroundColor: "#ffffff" }, files: api?.getFiles() || {} };
    download(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `${name}.excalidraw`);
  };

  const selEnt = selected.length === 1 ? db.entities[live(els).find((e) => e.id === selected[0])?.customData?.refId] : undefined;
  const issues = check.missing.length + check.stale.length + check.undocumented.length;
  const last = diagram.revisions[diagram.revisions.length - 1];

  return (
    <div className="studio-main">
      <div className="studio-top">
        <input
          className="title-input"
          readOnly={!canDraw}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name !== diagram.name && upsertDiagram({ ...diagram, name })}
        />
        <Badge color="#64748b">{KIND_LABEL[diagram.kind || "applicatif"]}{diagram.infraView ? ` · ${diagram.infraView}` : ""}</Badge>
        {diagram.access === "owner" ? (
          <Badge color={(diagram.shares || []).length ? "#0e7490" : "#7c3aed"}>{(diagram.shares || []).length ? "partagé" : "privé"}</Badge>
        ) : (
          <Badge color="#0e7490">de {diagram.ownerName || diagram.owner} · {diagram.access === "write" ? "modification" : "consultation"}</Badge>
        )}
        {last && <Badge color={last.status === "Validée" ? "#018752" : "#64748b"}>v{last.n} · {last.status}</Badge>}
        <span className={`save-ind ${saved}`}>
          <Icon name={saved === "ok" ? "CloudCheck" : "CloudUpload"} size={14} />
          {saved === "ok" ? "Enregistré" : "Enregistrement…"}
        </span>
        <span className="grow" />
        {diagram.access === "owner" && (
          <Btn small kind="primary" icon="Share2" title={shareSummary(diagram.shares)} onClick={() => setModal("share")}>
            Partager
          </Btn>
        )}
        <Btn small icon="History" onClick={() => setModal("history")}>
          Versions ({diagram.revisions.length})
        </Btn>
        {canDraw && (
          <>
            <Btn small icon="GitCommitHorizontal" onClick={() => setModal("version")}>
              Créer une version
            </Btn>
            <Btn small icon="FileInput" onClick={() => setModal("import")}>
              Importer draw.io
            </Btn>
          </>
        )}
        <div className="dropdown">
          <ExportMenu onPng={exportPng} onSvg={exportSvg} onJson={exportJson} />
        </div>
      </div>
      <div className="studio-body">
        <div className="studio-canvas" ref={wrap} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <Excalidraw
            onExcalidrawAPI={(a: any) => a && onApi(a)}
            viewModeEnabled={!canDraw}
            initialData={initial as any}
            onChange={onChange as any}
            langCode="fr-FR"
            UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, toggleTheme: true } }}
          >
            <MainMenu>
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.DefaultItems.SaveAsImage />
              <MainMenu.DefaultItems.ToggleTheme allowSystemTheme={false} />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
              <MainMenu.DefaultItems.Help />
            </MainMenu>
          </Excalidraw>
        </div>
        {!sideOpen && (
          <div className="studio-side-tabs">
            <button type="button" title="Déplier : objets du référentiel à glisser sur le schéma" onClick={() => (setSide("objets"), setSideOpen(true))}>
              <Icon name="Library" size={16} />
              <span>Référentiel</span>
            </button>
            <button type="button" title="Déplier : cohérence entre le dessin et le référentiel" onClick={() => (setSide("coherence"), setSideOpen(true))}>
              <Icon name="ShieldCheck" size={16} />
              <span>Cohérence</span>
              {issues > 0 && <span className="nav-badge">{issues}</span>}
            </button>
          </div>
        )}
        {sideOpen && (
        <aside className="studio-side">
          <div className="row gap-s">
          <div className="seg small grow">
            <button className={side === "objets" ? "on" : ""} onClick={() => setSide("objets")}>
              <Icon name="Library" size={14} /> Référentiel
            </button>
            <button className={side === "coherence" ? "on" : ""} onClick={() => setSide("coherence")}>
              <Icon name="ShieldCheck" size={14} /> Cohérence {issues > 0 && <span className="nav-badge">{issues}</span>}
            </button>
          </div>
            <button type="button" className="icon-btn" title="Replier le panneau" aria-label="Replier le panneau" onClick={() => setSideOpen(false)}>
              <Icon name="ChevronRight" size={16} />
            </button>
          </div>
          {selEnt && (
            <div className="sel-card" style={{ borderLeftColor: TYPES[selEnt.type].color }}>
              <div className="muted small">Forme sélectionnée liée à</div>
              <EntityLink e={selEnt} />
              <div className="row gap-s mt-s">
                <Btn small icon="PanelRightOpen" onClick={() => openEntity(selEnt.id)}>
                  Fiche
                </Btn>
                {canDraw && <Btn small icon="Orbit" onClick={() => insertEcosystem(selEnt)}>
                  Ajouter son écosystème
                </Btn>}
              </div>
            </div>
          )}
          {side === "objets" ? <Palette onInsert={insert} onEco={insertEcosystem} linked={check.linked} readOnly={!canDraw} /> : <Coherence check={check} db={db} onSync={syncLabels} onAutoLink={autoLink} onCreate={createFromArrow} api={api} readOnly={!canDraw} />}
        </aside>
        )}
      </div>
      {modal === "version" && <VersionModal onClose={() => setModal(null)} onSave={createVersion} linked={check.linked.length} issues={issues} />}
      {modal === "share" && <ShareModal diagram={diagram} onClose={() => setModal(null)} />}
      {modal === "history" && <HistoryModal diagram={diagram} onClose={() => setModal(null)} onRestore={restore} onStatus={setRevStatus} />}
      {modal === "import" && (
        <ImportDrawio
          onClose={() => setModal(null)}
          onImport={(sk) => {
            if (!api) return;
            const add = convertToExcalidrawElements(sk as any);
            api.updateScene({ elements: [...api.getSceneElements(), ...add] });
            setTimeout(() => fitView(api, undefined, { animate: true }), 50);
            setModal(null);
            notify(`${sk.filter((s: any) => s.type !== "arrow").length} formes importées — utilisez « Rattacher automatiquement » pour les lier au référentiel`);
            setSide("coherence");
          }}
        />
      )}
    </div>
  );
}

function ExportMenu({ onPng, onSvg, onJson }: { onPng: () => void; onSvg: () => void; onJson: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn small icon="Download" onClick={() => setOpen(!open)}>
        Exporter
      </Btn>
      {open && (
        <div className="menu right" onMouseLeave={() => setOpen(false)}>
          <button onClick={() => (onPng(), setOpen(false))}>
            <Icon name="Image" size={14} /> Image PNG
          </button>
          <button onClick={() => (onSvg(), setOpen(false))}>
            <Icon name="FileCode" size={14} /> Vectoriel SVG
          </button>
          <button onClick={() => (onJson(), setOpen(false))}>
            <Icon name="Braces" size={14} /> Fichier .excalidraw
          </button>
        </div>
      )}
    </>
  );
}

function Palette({ onInsert, onEco, linked, readOnly }: { onInsert: (e: Entity) => void; onEco: (e: Entity) => void; linked: string[]; readOnly?: boolean }) {
  const db = useStore((s) => s.db);
  const [q, setQ] = useState("");
  const [t, setT] = useState<EntityType | "">("application");
  const list = Object.values(db.entities)
    .filter((e) => e.type !== "flow" && e.type !== "risk" && (!t || e.type === t) && (!q || e.name.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return (
    <div className="stack-s grow-col">
      <p className="muted small">{readOnly ? "Lecture seule : vous pouvez consulter ce schéma et les fiches, sans le modifier." : "Glissez un objet sur le schéma : la forme créée reste liée à sa fiche (renommage, suppression, impact)."}</p>
      <div className="input-icon">
        <Icon name="Search" size={14} />
        <input placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="row wrap gap-xs">
        {(["application", "process", "infra", "data", "actor", "site", "vendor"] as EntityType[]).map((x) => (
          <button key={x} className={`chip xs ${t === x ? "on" : ""}`} onClick={() => setT(t === x ? "" : x)} style={t === x ? { color: TYPES[x].color, borderColor: TYPES[x].color, background: TYPES[x].bg } : undefined}>
            {TYPES[x].label}
          </button>
        ))}
      </div>
      <ul className="pal">
        {list.map((e) => (
          <li key={e.id} draggable={!readOnly} onDragStart={(ev) => (ev.dataTransfer.setData("text/x-ref", e.id), (ev.dataTransfer.effectAllowed = "copy"))} onClick={() => readOnly && openEntity(e.id)}>
            <span className="pal-ic" style={{ background: TYPES[e.type].bg, color: TYPES[e.type].color }}>
              <Icon name={TYPES[e.type].icon} size={14} />
            </span>
            <span className="grow">
              {e.name}
              {linked.includes(e.id) && <Icon name="Link" size={11} className="muted" />}
            </span>
            {!readOnly && (
              <>
                <button className="icon-btn sm" title="Insérer au centre" onClick={() => onInsert(e)}>
                  <Icon name="Plus" size={14} />
                </button>
                <button className="icon-btn sm" title="Insérer avec son écosystème" onClick={() => onEco(e)}>
                  <Icon name="Orbit" size={14} />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Coherence({ check, db, onSync, onAutoLink, onCreate, api, readOnly }: any) {
  const focus = (id: string) => {
    if (!api) return;
    const el = api.getSceneElements().find((e: any) => e.id === id);
    if (el) fitView(api, [el], { animate: true, fit: "none" }), api.updateScene({ appState: { selectedElementIds: { [id]: true } } });
  };
  return (
    <div className="stack">
      <div className="coh-sum">
        <div>
          <b>{check.linked.length}</b>
          <span className="small muted">objets liés</span>
        </div>
        <div>
          <b style={{ color: check.unlinked.length ? "#d97706" : undefined }}>{check.unlinked.length}</b>
          <span className="small muted">formes libres</span>
        </div>
        <div>
          <b style={{ color: check.undocumented.length ? "#EF3125" : undefined }}>{check.undocumented.length}</b>
          <span className="small muted">liens non référencés</span>
        </div>
      </div>
      {check.missing.length > 0 && (
        <div className="coh-block err">
          <div className="group-t">Objets supprimés du référentiel</div>
          {check.missing.map((s: any) => (
            <button key={s.id} className="coh-item" onClick={() => focus(s.id)}>
              <Icon name="CircleX" size={14} /> Forme orpheline (réf. {s.customData.refId})
            </button>
          ))}
        </div>
      )}
      {check.stale.length > 0 && (
        <div className="coh-block warn">
          <div className="group-t">Libellés obsolètes</div>
          {check.stale.map((s: any) => (
            <button key={s.id} className="coh-item" onClick={() => focus(s.id)}>
              <Icon name="RefreshCw" size={14} /> {db.entities[s.customData.refId]?.name}
            </button>
          ))}
          {!readOnly && <Btn small icon="RefreshCw" onClick={onSync}>
            Synchroniser les libellés
          </Btn>}
        </div>
      )}
      {check.undocumented.length > 0 && (
        <div className="coh-block err">
          <div className="group-t">Liens dessinés absents du référentiel</div>
          {check.undocumented.map((x: any) => (
            <div key={x.a.id} className="coh-item col">
              <button className="row gap-s" onClick={() => focus(x.a.id)}>
                <Icon name="MoveRight" size={14} />
                {db.entities[x.s].name} → {db.entities[x.t].name}
              </button>
              {!readOnly && (
                <div className="row gap-s">
                  {!(db.entities[x.s].type === "process" && db.entities[x.t].type === "process") && (
                    <Btn small onClick={() => onCreate(x.s, x.t, "flow")}>
                      Créer un flux
                    </Btn>
                  )}
                  <Btn small onClick={() => onCreate(x.s, x.t, "depends")}>
                    {db.entities[x.s].type === "process" && db.entities[x.t].type === "process" ? "Relier : « puis »" : "Créer un lien"}
                  </Btn>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {check.unlinked.length > 0 && (
        <div className="coh-block">
          <div className="group-t">Formes non rattachées</div>
          <p className="muted small">Ces formes portent un texte mais ne sont liées à aucun objet. Le rattachement automatique compare les libellés aux noms et codes du référentiel.</p>
          {!readOnly && <Btn small icon="Wand" onClick={onAutoLink}>
            Rattacher automatiquement
          </Btn>}
        </div>
      )}
      {!check.missing.length && !check.stale.length && !check.undocumented.length && (
        <div className="callout ok">
          <Icon name="CircleCheck" /> Le schéma est cohérent avec le référentiel.
        </div>
      )}
    </div>
  );
}

export function VersionModal({ onClose, onSave, linked, issues }: { onClose: () => void; onSave: (c: string, s: DiagramRevision["status"]) => void; linked: number; issues: number }) {
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState<DiagramRevision["status"]>("Brouillon");
  return (
    <Modal
      title="Créer une version"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="GitCommitHorizontal" onClick={() => onSave(comment, status)} disabled={status === "Validée" && !comment.trim()}>
            Enregistrer la version
          </Btn>
        </>
      }
    >
      <div className="stack">
        <p className="muted">Une version est un instantané immuable du schéma. Elle reste consultable même si le schéma évolue ensuite (exigence d'audit).</p>
        <label>
          Statut
          <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
            <option>Brouillon</option>
            <option>Validée</option>
          </select>
        </label>
        <label>
          Commentaire {status === "Validée" && "(obligatoire pour une validation)"}
          <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="ex. MEP du 12/12 : ajout du flux PDP, décommissionnement du legacy" />
        </label>
        <div className="muted small">
          {linked} objets du référentiel référencés dans cette version.
          {issues > 0 && <span style={{ color: "#EF3125" }}> {issues} incohérence(s) détectée(s) — à corriger avant validation.</span>}
        </div>
      </div>
    </Modal>
  );
}

export function HistoryModal({ diagram, onClose, onRestore, onStatus }: { diagram: Diagram; onClose: () => void; onRestore: (r: DiagramRevision) => void; onStatus: (n: number, s: DiagramRevision["status"]) => void }) {
  const db = useStore((s) => s.db);
  const revs = [...diagram.revisions].reverse();
  return (
    <Modal title={`Versions de « ${diagram.name} »`} onClose={onClose} wide>
      {!revs.length && <Empty title="Aucune version" icon="History">Créez une première version pour figer l'état du schéma.</Empty>}
      <ul className="revs">
        {revs.map((r) => {
          const prev = diagram.revisions.find((x) => x.n === r.sourceRevision);
          const added = prev ? r.linkedIds.filter((x) => !prev.linkedIds.includes(x)) : r.linkedIds;
          const removed = prev ? prev.linkedIds.filter((x) => !r.linkedIds.includes(x)) : [];
          return (
            <li key={r.n}>
              <div className="rev-n">v{r.n}</div>
              <div className="grow">
                <div className="row gap-s">
                  <Badge color={r.status === "Validée" ? "#018752" : r.status === "Obsolète" ? "#94a3b8" : "#64748b"}>{r.status}</Badge>
                  <span className="small">
                    {fmtDate(r.at, true)} · {r.by}
                  </span>
                </div>
                {r.comment && <div>{r.comment}</div>}
                <div className="small muted">
                  {r.linkedIds.length} objets liés
                  {prev && (
                    <>
                      {" "}
                      · depuis v{prev.n} : <span style={{ color: "#018752" }}>+{added.length}</span> / <span style={{ color: "#EF3125" }}>−{removed.length}</span>
                    </>
                  )}
                </div>
                {(added.length > 0 || removed.length > 0) && prev && (
                  <div className="small">
                    {added.map((id) => (
                      <span key={id} className="diff add">
                        + {db.entities[id]?.name || id}
                      </span>
                    ))}
                    {removed.map((id) => (
                      <span key={id} className="diff rem">
                        − {db.entities[id]?.name || id}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="col gap-s">
                <Btn small icon="RotateCcw" onClick={() => onRestore(r)}>
                  Restaurer
                </Btn>
                {r.status === "Brouillon" && (
                  <Btn small icon="BadgeCheck" onClick={() => onStatus(r.n, "Validée")}>
                    Valider
                  </Btn>
                )}
                {r.status === "Validée" && (
                  <Btn small kind="ghost" onClick={() => onStatus(r.n, "Obsolète")}>
                    Marquer obsolète
                  </Btn>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// Import d'un fichier .drawio : voir model/drawioImport.ts
// ---------------------------------------------------------------------
function ImportDrawio({ onClose, onImport }: { onClose: () => void; onImport: (sk: any[]) => void }) {
  const [err, setErr] = useState<string>();
  const sample = `<mxfile><diagram name="Exemple"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="ERP Sage X3" style="rounded=1;fillColor=#dae8fc;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="160" height="60" as="geometry"/></mxCell><mxCell id="b" value="Power BI" style="rounded=1;fillColor=#d5e8d4;" vertex="1" parent="1"><mxGeometry x="320" y="40" width="160" height="60" as="geometry"/></mxCell><mxCell id="c" value="Portail fioul" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="40" y="200" width="160" height="60" as="geometry"/></mxCell><mxCell id="e1" value="SQL" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell><mxCell id="e2" edge="1" parent="1" source="c" target="a"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`;
  const run = async (xml: string) => {
    try {
      setErr(undefined);
      const els = ((window as any).__excalidraw?.getSceneElements() || []).filter((e: any) => !e.isDeleted);
      const maxX = els.length ? Math.max(...els.map((e: any) => e.x + (e.width || 0))) + 120 : 0;
      const minY = els.length ? Math.min(...els.map((e: any) => e.y)) : 0;
      onImport(await drawioToSkeleton(xml, maxX, minY));
    } catch (e: any) {
      setErr(e.message || String(e));
    }
  };
  return (
    <Modal title="Importer un schéma draw.io (.drawio / .xml)" onClose={onClose}>
      <div className="stack">
        <p className="muted">Reprise des schémas existants (DynDraw, draw.io desktop) : toutes les pages, les zones en pointillé, les formes et leurs couleurs, les tailles de texte, les connecteurs avec leurs coudes et leurs libellés. Le rattachement au référentiel se fait ensuite en un clic.</p>
        <input type="file" accept=".drawio,.xml" onChange={async (e) => e.target.files?.[0] && run(await e.target.files[0].text())} />
        <Btn icon="FlaskConical" onClick={() => run(sample)}>
          Essayer avec un exemple
        </Btn>
        {err && <div className="callout err">{err}</div>}
      </div>
    </Modal>
  );
}

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
