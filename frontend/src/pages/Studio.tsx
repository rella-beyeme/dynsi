import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEMO } from "../api";
import { Excalidraw, convertToExcalidrawElements, exportScene, viewportCoordsToSceneCoords, MainMenu } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { uid, useStore } from "../model/store";
import type { Diagram, DiagramRevision, Entity, EntityType } from "../model/types";
import { TYPES } from "../model/schema";
import { FONT, anchor, buildView, nodeSkeleton, sub, viewToSkeleton, wrapLabel } from "../model/graph";
import { similarity } from "../model/discovery";
import { Badge, Btn, Empty, EntityLink, Icon, Modal, fmtDate, openEntity } from "../ui/kit";
import { go } from "../ui/nav";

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
  const notify = useStore((s) => s.notify);

  // Schéma d'exemple au premier lancement
  useEffect(() => {
    if (DEMO && db.diagrams.length === 0 && (db.entities["pro-vente"] || db.entities["pro-fact-fourn"])) {
      const focus = db.entities["pro-fact-fourn"] ? "pro-fact-fourn" : "pro-vente";
      const v = buildView(db, { mode: "urbanisation", focusId: focus, layers: ["process", "application", "infra"] });
      upsertDiagram({ id: "dgm-exemple", name: `Outillage – ${db.entities[focus].name}`, description: "Généré depuis la vue d'urbanisation", elements: [], updatedAt: new Date().toISOString(), updatedBy: db.currentUser, revisions: [], published: true, pendingSkeleton: viewToSkeleton(v) } as any);
    }
  }, []);

  const me = useStore((s) => s.username)();
  const visibleDiagrams = db.diagrams.filter((d) => d.published !== false || d.owner === me);
  const current = visibleDiagrams.find((d) => d.id === params.id) || visibleDiagrams[0];
  const canDraw = useStore((s) => s.canWrite("diagram"));
  if (!current)
    return (
      <div className="studio">
        <div className="grow">
          <Empty icon="PenTool" title="Aucun schéma pour l'instant">
            Créez un schéma vierge, ou ouvrez une vue de « Cartographie » dans le Studio pour partir d'un schéma déjà relié au référentiel. Un nouveau schéma reste un brouillon personnel jusqu'à ce que vous le publiiez.
            {canDraw && <div className="mt-m">
              <Btn
                kind="primary"
                icon="Plus"
                onClick={() => {
                  const id = uid("dgm");
                  upsertDiagram({ id, name: "Nouveau schéma", elements: [], updatedAt: new Date().toISOString(), updatedBy: db.currentUser, revisions: [] });
                  go("studio", { id });
                }}
              >
                Nouveau schéma
              </Btn>
            </div>}
          </Empty>
        </div>
      </div>
    );
  return (
    <div className="studio">
      <DiagramList currentId={current.id} />
      <Editor key={current.id} diagram={current} />
    </div>
  );
}

function DiagramList({ currentId }: { currentId: string }) {
  const db = useStore((s) => s.db);
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const del = useStore((s) => s.deleteDiagram);
  const canDraw = useStore((s) => s.canWrite("diagram"));
  const isDsi = useStore((s) => s.isDsi)();
  const me = useStore((s) => s.username)();
  const [armed, setArmed] = useState<string>();
  const drafts = db.diagrams.filter((d) => d.published === false && d.owner === me);
  const published = db.diagrams.filter((d) => d.published !== false);
  const item = (d: Diagram) => {
    const last = d.revisions[d.revisions.length - 1];
    const deletable = isDsi || (d.published === false && d.owner === me);
    return (
      <li key={d.id} className={d.id === currentId ? "on" : ""}>
        <button className="grow" onClick={() => go("studio", { id: d.id })}>
          <Icon name={d.published === false ? "Pencil" : "FileImage"} size={14} />
          <span className="grow">
            {d.name}
            <span className="muted small block">
              {linkedIds(d.elements).length} objets liés · {last ? `v${last.n} ${last.status}` : "aucune version"}
            </span>
          </span>
        </button>
        {d.id === currentId && deletable && (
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
        <Btn
          small
          kind="primary"
          icon="Plus"
          onClick={() => {
            const id = uid("dgm");
            upsertDiagram({ id, name: "Nouveau schéma", elements: [], updatedAt: new Date().toISOString(), updatedBy: db.currentUser, revisions: [] });
            go("studio", { id });
          }}
        >
          Nouveau schéma
        </Btn>
      )}
      {drafts.length > 0 && (
        <>
          <div className="group-t mt-s">Mes brouillons</div>
          <ul>{drafts.map(item)}</ul>
        </>
      )}
      <div className="group-t mt-s">Schémas publiés</div>
      {published.length ? <ul>{published.map(item)}</ul> : <p className="muted small">Aucun schéma publié pour l'instant.</p>}
      <p className="muted small">Un brouillon n'est visible que de vous. Publiez-le pour le rendre visible de tous. Depuis « Cartographie », « Ouvrir dans le Studio » crée un brouillon lié au référentiel.</p>
    </aside>
  );
}

function Editor({ diagram }: { diagram: Diagram & { pendingSkeleton?: any[] } }) {
  const db = useStore((s) => s.db);
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const upsert = useStore((s) => s.upsertEntity);
  const addRel = useStore((s) => s.addRelation);
  const log = useStore((s) => s.log);
  const notify = useStore((s) => s.notify);
  const [api, setApi] = useState<any>(null);
  const me = useStore((s) => s.username)();
  const isDsi = useStore((s) => s.isDsi)();
  const publish = useStore((s) => s.publishDiagram);
  const isDraft = diagram.published === false;
  // Un brouillon ne se modifie que par son auteur ; un lecteur ne dessine pas
  const canDraw = useStore((s) => s.canWrite("diagram")) && (!isDraft || !diagram.owner || diagram.owner === me);
  const [els, setEls] = useState<readonly any[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [saved, setSaved] = useState<"ok" | "pending">("ok");
  const [side, setSide] = useState<"objets" | "coherence">("objets");
  const [modal, setModal] = useState<null | "version" | "history" | "import">(null);
  const [name, setName] = useState(diagram.name);
  const wrap = useRef<HTMLDivElement>(null);
  const timer = useRef<any>();
  const diagRef = useRef(diagram);
  diagRef.current = diagram;

  const initial = useMemo(
    () => ({ elements: diagram.elements, appState: { viewBackgroundColor: "#ffffff", currentItemFontFamily: 6, currentItemRoughness: 0, gridModeEnabled: false }, files: diagram.files || {}, scrollToContent: true }),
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
        {isDraft ? <Badge color="#7c3aed">brouillon personnel</Badge> : <Badge color="#018752">publié</Badge>}
        {last && <Badge color={last.status === "Validée" ? "#018752" : "#64748b"}>v{last.n} · {last.status}</Badge>}
        <span className={`save-ind ${saved}`}>
          <Icon name={saved === "ok" ? "CloudCheck" : "CloudUpload"} size={14} />
          {saved === "ok" ? "Enregistré" : "Enregistrement…"}
        </span>
        <span className="grow" />
        {isDraft && (diagram.owner === me || isDsi) && (
          <Btn small kind="primary" icon="Send" title="Le schéma devient visible de tous" onClick={() => (publish(diagram.id), notify("Schéma publié : il est visible de tous"))}>
            Publier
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
        <aside className="studio-side">
          <div className="seg small">
            <button className={side === "objets" ? "on" : ""} onClick={() => setSide("objets")}>
              <Icon name="Library" size={14} /> Référentiel
            </button>
            <button className={side === "coherence" ? "on" : ""} onClick={() => setSide("coherence")}>
              <Icon name="ShieldCheck" size={14} /> Cohérence {issues > 0 && <span className="nav-badge">{issues}</span>}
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
      </div>
      {modal === "version" && <VersionModal onClose={() => setModal(null)} onSave={createVersion} linked={check.linked.length} issues={issues} />}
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

function VersionModal({ onClose, onSave, linked, issues }: { onClose: () => void; onSave: (c: string, s: DiagramRevision["status"]) => void; linked: number; issues: number }) {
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

function HistoryModal({ diagram, onClose, onRestore, onStatus }: { diagram: Diagram; onClose: () => void; onRestore: (r: DiagramRevision) => void; onStatus: (n: number, s: DiagramRevision["status"]) => void }) {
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
// Import d'un fichier .drawio (reprise des schémas DynDraw existants)
// ---------------------------------------------------------------------
async function inflate(b64: string) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const ds = new (window as any).DecompressionStream("deflate-raw");
  const out = await new Response(new Blob([bin]).stream().pipeThrough(ds)).text();
  return decodeURIComponent(out);
}

export async function drawioToSkeleton(xml: string, ox = 0, oy = 0): Promise<any[]> {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  let model = doc.querySelector("mxGraphModel");
  if (!model) {
    const d = doc.querySelector("diagram");
    if (!d?.textContent?.trim()) throw new Error("Aucun diagramme trouvé dans le fichier");
    const inner = await inflate(d.textContent.trim());
    model = new DOMParser().parseFromString(inner, "text/xml").querySelector("mxGraphModel");
  }
  if (!model) throw new Error("Format draw.io non reconnu");
  const cells = [...model.querySelectorAll("mxCell")];
  const strip = (s: string) => {
    const t = document.createElement("div");
    t.innerHTML = s.replace(/<br\s*\/?>/gi, "\n");
    return (t.textContent || "").trim();
  };
  const sk: any[] = [];
  const ids = new Set<string>();
  const rects = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const c of cells) {
    if (c.getAttribute("vertex") !== "1") continue;
    const g = c.querySelector("mxGeometry");
    if (!g) continue;
    const style = c.getAttribute("style") || "";
    const x = ox + Number(g.getAttribute("x") || 0), y = oy + Number(g.getAttribute("y") || 0), w = Number(g.getAttribute("width") || 120), h = Number(g.getAttribute("height") || 60);
    const val = strip(c.getAttribute("value") || "");
    const id = `dio-${c.getAttribute("id")}`;
    ids.add(id);
    rects.set(id, { x, y, w, h });
    const fill = /fillColor=(#[0-9a-fA-F]{6})/.exec(style)?.[1];
    const stroke = /strokeColor=(#[0-9a-fA-F]{6})/.exec(style)?.[1];
    if (style.startsWith("text;")) {
      sk.push({ type: "text", id, x, y, text: val || " ", fontSize: 14, fontFamily: FONT });
      continue;
    }
    sk.push({
      type: /ellipse/.test(style) ? "ellipse" : /rhombus/.test(style) ? "diamond" : "rectangle",
      id,
      x,
      y,
      width: w,
      height: h,
      backgroundColor: fill || "transparent",
      strokeColor: stroke || "#1e293b",
      fillStyle: "solid",
      roughness: 0,
      roundness: /rounded=1/.test(style) ? { type: 3 } : null,
      label: val ? { text: val, fontSize: 14, fontFamily: FONT } : undefined,
    });
  }
  for (const c of cells) {
    if (c.getAttribute("edge") !== "1") continue;
    const s = `dio-${c.getAttribute("source")}`, t = `dio-${c.getAttribute("target")}`;
    if (!ids.has(s) || !ids.has(t)) continue;
    const val = strip(c.getAttribute("value") || "");
    const [sx, sy, ex, ey] = anchor(rects.get(s)!, rects.get(t)!);
    sk.push({ type: "arrow", x: sx, y: sy, width: Math.abs(ex - sx), height: Math.abs(ey - sy), points: [[0, 0], [ex - sx, ey - sy]], start: { id: s }, end: { id: t }, roughness: 0, strokeColor: "#475569", label: val ? { text: val, fontSize: 12, fontFamily: FONT } : undefined });
  }
  return sk;
}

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
        <p className="muted">Reprise des schémas existants (DynDraw, draw.io desktop). Formes, libellés, couleurs et connecteurs sont convertis ; le rattachement au référentiel se fait ensuite en un clic.</p>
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
