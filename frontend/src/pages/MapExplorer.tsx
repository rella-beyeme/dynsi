import React, { useEffect, useMemo, useState } from "react";
import { unitLabel } from "../model/org";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, useNodesState, useEdgesState, type Node, type Edge, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { uid, useStore } from "../model/store";
import type { DB, Entity, EntityType, MapMode, SavedView } from "../model/types";
import { CRIT_COLOR, RELATIONS, TYPES } from "../model/schema";
import { allEdges, buildView, computeImpact, computeUpstream, viewToSkeleton, type GView, type ViewParams } from "../model/graph";
import { Badge, Btn, EntityLink, EntityPicker, Icon } from "../ui/kit";
import { go } from "../ui/nav";
import { activeAlternatives, bestExit, euro, monthlyCost, solTypeLabel } from "../model/solution";

// =====================================================================
// Cartographie : on part d'une question et d'un objet, jamais de tout le SI.
// =====================================================================

const QUESTIONS: { id: MapMode; icon: string; q: string; ask: string; types: EntityType[]; title: string }[] = [
  { id: "impact", icon: "Zap", q: "Qu'est-ce qui s'arrête si un élément tombe en panne ?", ask: "Quel élément tombe en panne ou doit être arrêté ?", types: ["application", "infra", "site", "vendor"], title: "Si cet élément s'arrête" },
  { id: "dependances", icon: "Layers", q: "De quoi un service dépend-il ?", ask: "Quelle direction, quel département ou quelle solution ?", types: ["actor", "application"], title: "Ce dont il dépend" },
  { id: "ecosysteme", icon: "Orbit", q: "Avec quoi un élément est-il en relation ?", ask: "Quel élément voulez-vous situer ?", types: ["application", "infra", "data", "vendor", "site"], title: "Relations directes" },
  { id: "liens", icon: "Share2", q: "Ce dont un outil a besoin et ce qu'il alimente", ask: "Quel outil ?", types: ["application", "infra", "data"], title: "Liens" },
  // « Par où passe une donnée » et « Outillage d'un processus » : retirés avec les flux et les processus (8 décembre)
];
const ALL_LAYERS: EntityType[] = ["process", "application", "infra", "data", "actor", "site", "vendor", "risk"];
/** Par défaut : ni responsables ni fournisseurs (ils restent listés dans les fiches et le panneau d'impact). */
const DEFAULT_LAYERS: Record<MapMode, EntityType[]> = {
  ecosysteme: ["process", "application", "infra", "data"],
  urbanisation: ["process", "application", "infra"],
  flux: ["application", "infra"],
  impact: ["process", "application", "infra"],
  dependances: ["process", "application", "infra", "vendor"],
  liens: ["application", "infra", "data", "vendor"],
};
const SENS: [NonNullable<ViewParams["sens"]>, string, string][] = [
  ["up", "Ce dont il a besoin", "amont"],
  ["down", "Ce qu'il alimente", "aval"],
  ["both", "Les deux", ""],
];
/** Rouge : touché ou utilisé directement. Orange : indirectement, par un autre outil. */
const DIRECT = "#EF3125";
const INDIRECT = "#d97706";

function RefNode({ data }: NodeProps<Node<any>>) {
  const e = data.e;
  const entities = useStore((s) => s.db.entities);
  const m = TYPES[e.type as EntityType];
  const sub = e.type === "process" ? e.f.level : e.type === "infra" ? e.f.kind : e.type === "application" ? solTypeLabel(e.f) : e.type === "actor" ? unitLabel(entities, e) : m.label;
  return (
    <div className={`rnode ${data.dim ? "dim" : ""} ${data.focus ? "focus" : ""}`} style={{ borderColor: m.color, background: "#fff" }}>
      <Handle type="target" position={data.vertical ? Position.Top : Position.Left} />
      <div className="rnode-ic" style={{ background: m.bg, color: m.color }}>
        <Icon name={m.icon} size={16} />
      </div>
      <div className="rnode-t">
        <div className="rnode-n" title={e.name}>
          {e.name}
        </div>
        <div className="rnode-s">{sub || m.label}</div>
      </div>
      {e.f.criticality && <span className="rnode-crit" title={`Criticité ${e.f.criticality}`} style={{ background: CRIT_COLOR[e.f.criticality] }} />}
      {data.level !== undefined && data.level > 0 && data.level < 99 && (
        <span className={`rnode-lvl ${data.level > 1 ? "ind" : ""}`} title={data.level === 1 ? (data.up ? "Dépendance directe" : "Touché directement") : data.up ? `Dépendance indirecte (${data.level - 1} intermédiaire${data.level > 2 ? "s" : ""})` : `Touché en cascade (${data.level} étapes)`}>
          {data.level === 1 ? "direct" : data.up ? "indirect" : `+${data.level - 1}`}
        </span>
      )}
      {(e.f.eos && new Date(e.f.eos) < new Date()) || e.f.encrypted === false ? <span className="rnode-warn" title={e.f.encrypted === false ? "Flux non chiffré" : "Hors support éditeur"}>!</span> : null}
      <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} />
    </div>
  );
}
function LaneNode({ data }: NodeProps<Node<any>>) {
  return (
    <div className="lane" style={{ width: data.w, height: data.h, borderColor: data.color + "40", background: data.color + "08" }}>
      <span style={{ color: data.color }}>{data.label}</span>
    </div>
  );
}
const nodeTypes = { ref: RefNode, lane: LaneNode };

const plural = (n: number, s: string, p = s + "s") => `${n} ${n > 1 ? p : s}`;

/** Suggestions pour démarrer : les objets les plus structurants pour la question. */
function suggestions(db: DB, mode: MapMode): Entity[] {
  const all = Object.values(db.entities);
  if (mode === "flux") {
    const cnt = (d: Entity) => all.filter((f) => f.type === "flow" && (f.f.data || []).includes(d.id)).length;
    return all.filter((e) => e.type === "data").sort((a, b) => cnt(b) - cnt(a)).slice(0, 6);
  }
  if (mode === "urbanisation") return all.filter((e) => e.type === "process" && e.f.level === "Processus").slice(0, 6);
  if (mode === "impact") {
    return all
      .filter((e) => e.type === "infra" || e.type === "application")
      .map((e) => [e, computeImpact(db, e.id, 6).impacted.size] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map((x) => x[0]);
  }
  const deg = new Map<string, number>();
  for (const e of allEdges(db)) (deg.set(e.from, (deg.get(e.from) || 0) + 1), deg.set(e.to, (deg.get(e.to) || 0) + 1));
  return all.filter((e) => e.type === "application").sort((a, b) => (deg.get(b.id) || 0) - (deg.get(a.id) || 0)).slice(0, 6);
}

/** Phrase de lecture : ce que montre la vue, en une ou deux phrases. */
function readingSentence(db: DB, mode: MapMode, view: GView, focus?: string, dataId?: string, impact?: ReturnType<typeof computeImpact> | null): React.ReactNode {
  const e = focus ? db.entities[focus] : undefined;
  const count = (t: EntityType, filter?: (n: GView["nodes"][number]) => boolean) => view.nodes.filter((n) => n.e.type === t && n.id !== focus && (!filter || filter(n))).length;
  if (mode === "impact" && e && impact) {
    const touched = [...impact.impacted.entries()].filter(([, v]) => v.level > 0).map(([id]) => db.entities[id]);
    const procs = touched.filter((x) => x.type === "process");
    const urgent = procs.filter((p) => p.f.rto !== undefined && p.f.rto <= 4);
    const sols = touched.filter((x) => x.type === "application");
    const cost = sols.reduce((s, a) => s + monthlyCost(a.f), 0);
    const services = new Set(impact.actors.map((a) => a.actor.id)).size;
    if (!touched.length) return <>Aucun élément du référentiel ne dépend de « {e.name} ». Vérifiez que ses liens sont bien renseignés.</>;
    return (
      <>
        Si « {e.name} » s'arrête, <b>{plural(procs.length, "activité métier", "activités métier")}</b> {procs.length > 1 ? "seraient arrêtées" : "serait arrêtée"}
        {urgent.length > 0 && <>, dont <b>{urgent.length}</b> à relancer en moins de 4 h</>}, et <b>{plural(sols.length, "solution")}</b> {sols.length > 1 ? "seraient touchées" : "serait touchée"}
        {cost > 0 && <> ({euro(cost)} par mois de solutions touchées)</>}. {services > 0 && <>{plural(services, "service")} à prévenir.</>}
      </>
    );
  }
  if (mode === "dependances" && e) {
    // On compte ce que montre la carte (types affichés), pas tout le référentiel
    const shown = view.nodes.filter((n) => n.id !== e.id && (n.level ?? 0) > 0);
    const list = shown.map((n) => ({ x: n.e, v: { level: n.level! } }));
    const direct = list.filter((d) => d.v.level === 1);
    const indirect = list.filter((d) => d.v.level > 1);
    if (!list.length) return <>Aucune dépendance connue pour « {e.name} ». Elles apparaissent quand les fiches indiquent qui utilise quoi, les flux et les hébergements.</>;
    return (
      <>
        « {e.name} » {e.type === "actor" ? "utilise" : "dépend directement de"} <b style={{ color: DIRECT }}>{plural(direct.length, "élément")}</b>
        {indirect.length > 0 ? (
          <>
            {" "}et dépend <b style={{ color: INDIRECT }}>indirectement de {plural(indirect.length, "autre", "autres")}</b>, par ces outils (en orange)
          </>
        ) : null}
        .
      </>
    );
  }
  if (mode === "liens" && e) {
    const up = view.nodes.filter((n) => n.up).length;
    const down = view.nodes.filter((n) => !n.up && n.id !== e.id).length;
    if (!up && !down) return <>Aucun lien connu pour « {e.name} » dans ce sens. Les liens se renseignent dans l'onglet « Dépendances » de la fiche.</>;
    return (
      <>
        {up > 0 && (
          <>
            « {e.name} » a besoin de <b>{plural(up, "élément")}</b>
          </>
        )}
        {up > 0 && down > 0 ? " et " : ""}
        {down > 0 && (
          <>
            {up > 0 ? "en alimente" : `« ${e.name} » alimente`} <b>{plural(down, "élément")}</b>
          </>
        )}
        . Double-cliquez sur un élément pour afficher ses propres liens.
      </>
    );
  }
  if (mode === "ecosysteme" && e) {
    const parts = [
      [count("process"), "processus ou activité", "processus ou activités"],
      [count("application"), "solution", "solutions"],
      [count("infra"), "composant d'infrastructure", "composants d'infrastructure"],
      [count("data"), "donnée", "données"],
      [count("actor"), "service ou personne", "services ou personnes"],
      [count("vendor"), "fournisseur", "fournisseurs"],
      [count("site"), "site", "sites"],
    ].filter((p) => (p[0] as number) > 0) as [number, string, string?][];
    if (!parts.length) return <>« {e.name} » n'a encore aucun lien dans le référentiel.</>;
    return (
      <>
        « {e.name} » est directement relié à {parts.map(([n, s, p], i) => (
          <React.Fragment key={s}>
            {i > 0 && (i === parts.length - 1 ? " et " : ", ")}
            <b>{plural(n, s, p || s)}</b>
          </React.Fragment>
        ))}
        . Double-cliquez sur un élément pour le prendre comme centre.
      </>
    );
  }
  if (mode === "flux" && dataId) {
    const d = db.entities[dataId];
    const flows = Object.values(db.entities).filter((f) => f.type === "flow" && (f.f.data || []).includes(dataId));
    const clear = flows.filter((f) => f.f.encrypted === false);
    const users = db.relations.filter((r) => r.kind === "uses_data" && r.to === dataId).length;
    return (
      <>
        « {d?.name} » est manipulée par <b>{plural(users, "solution")}</b> et circule dans <b>{plural(flows.length, "flux", "flux")}</b>
        {clear.length > 0 ? (
          <>
            , dont <b style={{ color: "#EF3125" }}>{clear.length} non chiffré{clear.length > 1 ? "s" : ""}</b>
          </>
        ) : (
          <>, tous chiffrés ou non qualifiés</>
        )}
        .
      </>
    );
  }
  if (mode === "urbanisation" && e) {
    return (
      <>
        « {e.name} » comprend <b>{plural(count("process"), "activité")}</b>, outillée{count("process") > 1 ? "s" : ""} par <b>{plural(count("application"), "solution")}</b>
        {count("infra") > 0 && (
          <>
            , hébergée{count("application") > 1 ? "s" : ""} sur <b>{plural(count("infra"), "composant")}</b>
          </>
        )}
        .
      </>
    );
  }
  return null;
}

export default function MapExplorer({ params, onOpen }: { params: Record<string, string>; onOpen: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const saveView = useStore((s) => s.saveView);
  const deleteView = useStore((s) => s.deleteView);
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const canDraw = useStore((s) => s.canWrite("diagram"));
  const notify = useStore((s) => s.notify);
  const mode = (QUESTIONS.some((q) => q.id === params.mode) ? params.mode : undefined) as MapMode | undefined;
  const focus = mode && mode !== "flux" ? params.focus : undefined;
  const dataId = mode === "flux" ? params.data || params.focus : undefined;
  const question = QUESTIONS.find((q) => q.id === mode);
  const [depth, setDepth] = useState(1);
  const [layers, setLayers] = useState<EntityType[]>(mode ? DEFAULT_LAYERS[mode] : []);
  const [onlyData, setOnlyData] = useState(true);
  const [star, setStar] = useState(true);
  const [advanced, setAdvanced] = useState(false);
  const [viewName, setViewName] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    setLayers(DEFAULT_LAYERS[mode]);
    setDepth(mode === "impact" || mode === "liens" ? 6 : mode === "dependances" ? 3 : 1);
    setOnlyData(true);
  }, [mode]);

  const sens = (["up", "down", "both"].includes(params.sens) ? params.sens : "both") as NonNullable<ViewParams["sens"]>;
  const ready = !!mode && (mode === "flux" ? !!dataId && !!db.entities[dataId] : !!focus && !!db.entities[focus]);
  const view = useMemo(() => (ready ? buildView(db, { mode: mode!, focusId: focus, depth, layers, dataId, onlyData, starOnly: star, sens }) : { nodes: [], edges: [] }), [db, ready, mode, focus, depth, layers, dataId, onlyData, star, sens]);
  const impact = useMemo(() => (ready && mode === "impact" && focus ? computeImpact(db, focus, depth) : null), [db, ready, mode, focus, depth]);
  const upstream = useMemo(() => (ready && mode === "dependances" && focus ? computeUpstream(db, focus, depth) : null), [db, ready, mode, focus, depth]);
  const sugg = useMemo(() => (mode && !ready ? suggestions(db, mode) : []), [db, mode, ready]);

  const rfNodes: Node[] = useMemo(() => {
    const lanes: Node[] = (view.lanes || []).map((l, i) => ({
      id: `lane-${i}`,
      type: "lane",
      position: { x: 0, y: l.y },
      data: { label: l.label, color: l.color, w: Math.max(...view.nodes.map((n) => n.x + n.w), 600) + 40, h: l.h - 8 },
      draggable: false,
      selectable: false,
      zIndex: -1,
    }));
    return [
      ...lanes,
      ...view.nodes.map((n) => ({
        id: n.id,
        type: "ref",
        position: { x: n.x, y: n.y },
        data: { e: n.e, dim: n.dim, level: mode === "impact" || mode === "dependances" || mode === "liens" ? n.level : undefined, up: mode === "dependances" || (mode === "liens" && n.up), focus: n.id === focus && mode !== "urbanisation", vertical: mode === "urbanisation" },
      })),
    ];
  }, [view, focus, mode]);
  const rfEdges: Edge[] = useMemo(
    () =>
      view.edges.map((e) => {
        const color = e.kind === "impact-indirect" || e.kind === "dep-indirect" ? INDIRECT : e.highlight ? DIRECT : e.kind === "flow" ? "#0e7490" : e.kind === "supports" ? TYPES.process.color : "#94a3b8";
        return {
          id: e.id,
          source: e.from,
          target: e.to,
          label: mode === "flux" || mode === "dependances" || mode === "liens" || e.kind === "flow" || e.kind === "next" ? e.label : undefined,
          type: "smoothstep",
          animated: mode === "impact" && e.kind.startsWith("impact"),
          style: { stroke: color, strokeWidth: e.highlight || e.kind === "flow" ? 2 : 1.2, strokeDasharray: e.dashed ? "5 4" : undefined, opacity: mode === "flux" && dataId && !e.highlight ? 0.35 : 1 },
          labelStyle: { fontSize: 10, fill: "#334155" },
          labelBgStyle: { fill: "#fff", fillOpacity: 0.9 },
          markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
        };
      }),
    [view, mode, dataId]
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(rfNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(rfEdges);
  useEffect(() => setNodes(rfNodes), [rfNodes]);
  useEffect(() => setEdges(rfEdges), [rfEdges]);

  const pick = (id?: string) => mode && go("carto", mode === "flux" ? { mode, data: id } : mode === "liens" ? { mode, focus: id, sens } : { mode, focus: id });
  const subject = focus ? db.entities[focus] : dataId ? db.entities[dataId] : undefined;
  const title = question && subject ? `${question.title} – ${subject.name}` : question?.title || "";

  const applyView = (v: SavedView) => {
    go("carto", v.mode === "flux" ? { mode: v.mode, data: v.dataId } : { mode: v.mode, focus: v.focusId });
    setTimeout(() => {
      setLayers(v.layers);
      setDepth(v.depth || 1);
    }, 0);
  };
  const commitView = () => {
    if (!viewName?.trim() || !mode) return setViewName(null);
    saveView({ id: uid("view"), name: viewName.trim(), mode, focusId: focus, depth, layers, dataId, createdBy: db.currentUser, createdAt: new Date().toISOString() });
    notify("Vue enregistrée");
    setViewName(null);
  };
  const toStudio = () => {
    const pos = new Map(nodes.map((n) => [n.id, n.position]));
    const v2 = { ...view, nodes: view.nodes.map((n) => ({ ...n, x: pos.get(n.id)?.x ?? n.x, y: pos.get(n.id)?.y ?? n.y })) };
    const id = uid("dgm");
    upsertDiagram({ id, name: title, elements: [], updatedAt: new Date().toISOString(), updatedBy: db.currentUser, revisions: [], pendingSkeleton: viewToSkeleton(v2) } as any);
    notify("Schéma applicatif créé, privé : chaque forme reste liée au référentiel");
    go("studio", { id });
  };
  const mail = () => {
    if (!impact || !focus) return;
    const emails = [...new Set(impact.actors.map((a) => a.actor.f.email).filter(Boolean))];
    const procs = [...impact.impacted.keys()].map((k) => db.entities[k]).filter((e) => e?.type === "process");
    const apps = [...impact.impacted.keys()].map((k) => db.entities[k]).filter((e) => e?.type === "application");
    const services = [...new Set(impact.actors.map((a) => a.actor.name))];
    const subject = `[Information DSI] Intervention sur ${db.entities[focus].name}`;
    const body = `Bonjour,\n\nUne intervention est prévue sur « ${db.entities[focus].name} » le [date] de [heure] à [heure].\n\nSolutions potentiellement impactées :\n${apps.map((a) => "- " + a.name).join("\n")}\n\nActivités métier concernées :\n${procs.map((p) => `- ${p.name}${p.f.rto ? ` (DIMA ${p.f.rto} h)` : ""}`).join("\n")}\n\nServices concernés : ${services.join(", ")}\n\nCordialement,\nLa DSI`;
    location.href = `mailto:${emails.join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  // ---------------- Accueil : la question ----------------
  if (!mode)
    return (
      <div className="page">
        <div className="ask">
          <h1>Que voulez-vous savoir ?</h1>
          <p className="muted">Choisissez une question, puis l'élément qui vous intéresse. La carte n'affiche que ce qui y répond.</p>
          <div className="ask-grid">
            {QUESTIONS.map((q) => (
              <button key={q.id} className="ask-card" onClick={() => go("carto", { mode: q.id })}>
                <Icon name={q.icon} size={22} />
                <span>{q.q}</span>
                <Icon name="ChevronRight" size={18} />
              </button>
            ))}
          </div>
          {db.views.length > 0 && (
            <div className="ask-views">
              <div className="group-t">Vues enregistrées</div>
              <div className="row wrap gap-s">
                {db.views.map((v) => (
                  <button key={v.id} className="chip" onClick={() => applyView(v)}>
                    <Icon name={QUESTIONS.find((q) => q.id === v.mode)?.icon || "Eye"} size={13} /> {v.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );

  // ---------------- Choix de l'objet ----------------
  if (!ready)
    return (
      <div className="page">
        <div className="ask">
          <button className="link" onClick={() => go("carto")}>
            ← Cartographie
          </button>
          <h1>{question!.q}</h1>
          <label className="ask-pick">
            {question!.ask}
            <EntityPicker value={undefined} onChange={pick} types={question!.types} placeholder="Tapez un nom…" />
          </label>
          {sugg.length > 0 && (
            <>
              <div className="group-t">Pour commencer</div>
              <div className="ask-sugg">
                {sugg.map((e) => (
                  <button key={e.id} onClick={() => pick(e.id)} style={{ borderLeftColor: TYPES[e.type].color }}>
                    <Icon name={TYPES[e.type].icon} size={15} style={{ color: TYPES[e.type].color }} />
                    <span>{e.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );

  // ---------------- La carte ----------------
  const presentTypes = [...new Set(view.nodes.map((n) => n.e.type))] as EntityType[];
  const solsTouched = impact ? [...impact.impacted.entries()].filter(([k, v]) => v.level > 0 && db.entities[k]?.type === "application") : [];
  return (
    <div className="mapx">
      <aside className="mapx-side">
        <button className="link" onClick={() => go("carto")}>
          ← Cartographie
        </button>
          {params.back && db.entities[params.back] && (
            <button className="link back-chip" onClick={() => onOpen(params.back)}>
              ← Revenir à la fiche {db.entities[params.back].name}
            </button>
          )}
        <h3 className="mapx-q">
          <Icon name={question!.icon} size={16} /> {question!.q}
        </h3>
        <label>
          {question!.ask}
          <EntityPicker value={mode === "flux" ? dataId : focus} onChange={(id) => id && pick(id)} types={question!.types} />
        </label>
        {mode === "liens" && (
          <div className="sens" role="group" aria-label="Afficher">
            <div className="group-t">Afficher</div>
            {SENS.map(([k, t, hint]) => (
              <button key={k} type="button" aria-pressed={sens === k} className={`sens-b ${sens === k ? "on" : ""}`} onClick={() => go("carto", { mode: "liens", focus: focus || "", sens: k })}>
                {t} {hint && <span className="muted">({hint})</span>}
              </button>
            ))}
          </div>
        )}
        <div className="reading">{readingSentence(db, mode, view, focus, dataId, impact)}</div>

        <div>
          <div className="group-t">Légende</div>
          <ul className="legend">
            {presentTypes.map((t) => (
              <li key={t}>
                <span className="lg-box" style={{ borderColor: TYPES[t].color, background: TYPES[t].bg }} />
                {TYPES[t].plural}
              </li>
            ))}
            {mode === "impact" && (
              <>
                <li>
                  <span className="lg-line" style={{ borderColor: DIRECT }} /> touché directement
                </li>
                <li>
                  <span className="lg-line dashed" style={{ borderColor: INDIRECT }} /> touché indirectement, par un autre outil (« +1 », « +2 »… étapes)
                </li>
              </>
            )}
            {mode === "dependances" && (
              <>
                <li>
                  <span className="lg-line" style={{ borderColor: DIRECT }} /> dépendance directe
                </li>
                <li>
                  <span className="lg-line dashed" style={{ borderColor: INDIRECT }} /> dépendance indirecte (ex. la Comptabilité utilise Anael, alimenté par Gescom)
                </li>
              </>
            )}
            {mode === "liens" && (
              <>
                <li>
                  <span className="lg-line" style={{ borderColor: DIRECT }} /> lien direct
                </li>
                <li>
                  <span className="lg-line dashed" style={{ borderColor: INDIRECT }} /> lien indirect, par un autre outil
                </li>
                <li className="muted">À gauche, ce dont l'outil a besoin ; à droite, ce qu'il alimente.</li>
              </>
            )}
            {mode === "flux" && (
              <>
                <li>
                  <span className="lg-line" style={{ borderColor: "#EF3125" }} /> chemin de la donnée
                </li>
                <li>
                  <span className="lg-line" style={{ borderColor: "#0e7490" }} /> autre flux
                </li>
              </>
            )}
            {mode === "urbanisation" && (
              <li>
                <span className="lg-line" style={{ borderColor: "#EF3125" }} /> « puis » : étape suivante du processus
              </li>
            )}
            {(mode === "ecosysteme" || mode === "urbanisation") && (
              <>
                <li>
                  <span className="lg-line" style={{ borderColor: "#94a3b8" }} /> lien (héberge, dépend de, supporte…)
                </li>
                <li>
                  <span className="lg-line" style={{ borderColor: "#0e7490" }} /> flux de données entre solutions
                </li>
                <li>
                  <span className="lg-line dashed" style={{ borderColor: "#94a3b8" }} /> rattachement (fait partie de, responsable)
                </li>
              </>
            )}
            <li>
              <span className="lg-dot" style={{ background: CRIT_COLOR["Vitale"] }} /> pastille : criticité · <b>!</b> : point d'attention
            </li>
          </ul>
        </div>

        <div className="row gap-s wrap">
          {canDraw && (
            <Btn small kind="primary" icon="PenTool" onClick={toStudio} disabled={!view.nodes.length}>
              Ouvrir en schéma
            </Btn>
          )}
          <Btn small icon="SlidersHorizontal" onClick={() => setAdvanced(!advanced)}>
            {advanced ? "Masquer les options" : "Plus d'options"}
          </Btn>
        </div>

        {advanced && (
          <div className="adv">
            {mode === "ecosysteme" && focus && <EcoWhy focus={focus} onOpen={onOpen} />}
            {(mode === "ecosysteme" || mode === "impact" || mode === "dependances" || mode === "liens") && (
              <label>
                {mode !== "ecosysteme" ? `Cascade : ${depth} étape${depth > 1 ? "s" : ""} au plus` : `Distance : ${depth === 1 ? "voisins directs" : depth + " niveaux"}`}
                <input type="range" min={1} max={mode !== "ecosysteme" ? 8 : 3} value={depth} onChange={(e) => setDepth(Number(e.target.value))} />
              </label>
            )}
            {mode === "ecosysteme" && (
              <label className="switch">
                <input type="checkbox" checked={!star} onChange={(e) => setStar(!e.target.checked)} />
                <span />
                Afficher aussi les liens entre voisins
              </label>
            )}
            {mode === "flux" && (
              <label className="switch">
                <input type="checkbox" checked={onlyData} onChange={(e) => setOnlyData(e.target.checked)} />
                <span />
                N'afficher que les flux de cette donnée
              </label>
            )}
            {mode !== "urbanisation" ? (
              <div>
                <div className="group-t">Types affichés</div>
                <div className="row wrap gap-s">
                  {ALL_LAYERS.map((t) => {
                    const on = layers.includes(t);
                    return (
                      <button key={t} className={`chip ${on ? "on" : ""}`} style={on ? { borderColor: TYPES[t].color, color: TYPES[t].color, background: TYPES[t].bg } : undefined} onClick={() => setLayers(on ? layers.filter((x) => x !== t) : [...layers, t])}>
                        {TYPES[t].plural.split(" ")[0]}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <label className="switch">
                <input type="checkbox" checked={layers.includes("infra")} onChange={(e) => setLayers(e.target.checked ? [...layers, "infra"] : layers.filter((x) => x !== "infra"))} />
                <span />
                Afficher l'infrastructure
              </label>
            )}
            {viewName !== null ? (
              <div className="row gap-s">
                <input autoFocus className="grow" value={viewName} onChange={(e) => setViewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commitView()} />
                <Btn small kind="primary" icon="Check" onClick={commitView} />
              </div>
            ) : (
              <Btn small icon="Bookmark" onClick={() => setViewName(title)}>
                Enregistrer cette vue
              </Btn>
            )}
            {db.views.length > 0 && (
              <div>
                <div className="group-t">Vues enregistrées</div>
                <ul className="views">
                  {db.views.map((v) => (
                    <li key={v.id}>
                      <button onClick={() => applyView(v)}>
                        <Icon name={QUESTIONS.find((q) => q.id === v.mode)?.icon || "Eye"} size={14} />
                        <span className="grow">{v.name}</span>
                      </button>
                      <button className="icon-btn sm" title="Supprimer" onClick={() => deleteView(v.id)}>
                        <Icon name="X" size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </aside>

      <div className="mapx-canvas">
        {view.nodes.length === 0 ? (
          <div className="empty">
            <Icon name="Network" size={28} />
            <strong>Rien à afficher</strong>
            <span className="muted">Cet élément n'a pas encore de lien dans le référentiel.</span>
          </div>
        ) : (
          <ReactFlow
            key={`${mode}-${focus}-${dataId}-${depth}-${layers.join(".")}-${star}-${onlyData}`}
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes}
            onNodeClick={(_, n) => n.type === "ref" && onOpen(n.id)}
            onNodeDoubleClick={(_, n) => n.type === "ref" && mode !== "urbanisation" && mode !== "flux" && pick(n.id)}
            fitView
            fitViewOptions={{ padding: 0.15 }}
            minZoom={0.1}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={22} color="#e2e8f0" />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
        <div className="map-legend">
          {view.nodes.length} éléments · <span className="muted">clic = fiche{mode !== "urbanisation" && mode !== "flux" ? " · double-clic = recentrer" : ""} · glisser = réorganiser</span>
        </div>
      </div>

      {upstream && focus && (
        <aside className="mapx-impact">
          <h3>
            <Icon name="Layers" /> Ce dont « {db.entities[focus]?.name} » dépend
          </h3>
          <DepBlock title="Directement" color={DIRECT} items={[...upstream.entries()].filter(([k, v]) => v.level === 1 && view.nodes.some((n) => n.id === k))} />
          <DepBlock title="Indirectement, par un autre outil" color={INDIRECT} items={[...upstream.entries()].filter(([k, v]) => v.level > 1 && view.nodes.some((n) => n.id === k))} />
          <p className="muted small">Les dépendances viennent des fiches : qui utilise quoi, flux entre outils, hébergements, liens « dépend de ». Plus elles sont renseignées, plus la réponse est complète.</p>
        </aside>
      )}
      {impact && focus && (
        <aside className="mapx-impact">
          <h3>
            <Icon name="Zap" /> Si « {db.entities[focus]?.name} » s'arrête
          </h3>
          <ImpactBlock
            title="Activités métier arrêtées"
            items={[...impact.impacted.entries()].filter(([k, v]) => v.level > 0 && db.entities[k]?.type === "process").sort((a, b) => (db.entities[a[0]].f.rto ?? 999) - (db.entities[b[0]].f.rto ?? 999))}
            extra={(id) => (db.entities[id].f.rto ? <Badge color={db.entities[id].f.rto <= 4 ? "#EF3125" : "#d97706"}>à relancer en {db.entities[id].f.rto} h</Badge> : null)}
          />
          <ImpactBlock
            title="Solutions touchées directement"
            items={solsTouched.filter(([, v]) => v.level === 1)}
            extra={(id) => {
              const f = db.entities[id].f;
              return f.criticality ? <Badge color={CRIT_COLOR[f.criticality]}>criticité {f.criticality.toLowerCase()}</Badge> : null;
            }}
          />
          <ImpactBlock
            title="Solutions touchées indirectement"
            color={INDIRECT}
            items={solsTouched.filter(([, v]) => v.level > 1)}
            extra={(id) => {
              const f = db.entities[id].f;
              const ex = bestExit(f);
              return (
                <span className="imp-sol">
                  {monthlyCost(f) > 0 && <span>{euro(monthlyCost(f))}/mois</span>}
                  {f.criticality && <Badge color={CRIT_COLOR[f.criticality]}>criticité {f.criticality.toLowerCase()}</Badge>}
                  <span className="muted">{activeAlternatives(f).length ? (ex.weeks !== undefined ? `sortie ≈ ${ex.weeks} sem.` : "") : "pas d'alternative"}</span>
                </span>
              );
            }}
          />
          {solsTouched.length > 0 && <div className="imp-total">Coût des solutions touchées : <b>{euro(solsTouched.reduce((s, [id]) => s + monthlyCost(db.entities[id].f), 0))}</b> / mois</div>}
          <ImpactBlock title="Infrastructure en cascade" items={[...impact.impacted.entries()].filter(([k, v]) => v.level > 0 && db.entities[k]?.type === "infra")} />
          <div className="group-t">Services et personnes à prévenir</div>
          <ul className="linklist">
            {[...new Map(impact.actors.map((a) => [a.actor.id, a])).values()].map((a) => (
              <li key={a.actor.id}>
                <EntityLink e={a.actor} />
                <span className="muted small">{a.actor.f.email || a.role}</span>
              </li>
            ))}
          </ul>
          <Btn kind="primary" icon="Mail" onClick={mail} disabled={!impact.actors.length}>
            Préparer la communication ciblée
          </Btn>
        </aside>
      )}
    </div>
  );
}

function DepBlock({ title, items, color }: { title: string; color: string; items: [string, { level: number; via?: string; reason?: string }][] }) {
  const db = useStore((s) => s.db);
  if (!items.length) return null;
  return (
    <>
      <div className="group-t" style={{ color }}>
        {title} <span className="cnt">{items.length}</span>
      </div>
      <ul className="linklist">
        {items.map(([id, v]) => (
          <li key={id}>
            <EntityLink e={db.entities[id]} />
            <span className="grow" />
            <span className="muted small">{db.entities[v.via!]?.type === "actor" ? v.reason : `via ${db.entities[v.via!]?.name}`}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function ImpactBlock({ title, items, extra, color }: { title: string; items: [string, { level: number; via?: string; reason?: string }][]; extra?: (id: string) => React.ReactNode; color?: string }) {
  const db = useStore((s) => s.db);
  if (!items.length) return null;
  return (
    <>
      <div className="group-t" style={color ? { color } : undefined}>
        {title} <span className="cnt">{items.length}</span>
      </div>
      <ul className="linklist">
        {items.map(([id, v]) => (
          <li key={id} title={`${v.reason || ""} ${v.via ? db.entities[v.via]?.name : ""}`}>
            <EntityLink e={db.entities[id]} />
            <span className="grow" />
            {extra?.(id)}
            <span className="muted small">{v.level === 1 ? "direct" : `+${v.level - 1}`}</span>
          </li>
        ))}
      </ul>
    </>
  );
}


/** Point 8 : pourquoi chaque élément voisin est affiché (le lien qui le relie) */
function EcoWhy({ focus, onOpen }: { focus: string; onOpen: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const rows = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const g of allEdges(db)) {
      if (g.from !== focus && g.to !== focus) continue;
      const other = g.from === focus ? g.to : g.from;
      if (!db.entities[other]) continue;
      const rel = (RELATIONS as any)[g.kind];
      const why =
        g.kind === "owner" ? (g.from === focus ? "elle en est propriétaire" : "direction propriétaire") :
        g.kind === "user" ? (g.from === focus ? "elle l'utilise" : "l'utilise") :
        g.kind === "parent" ? (g.from === focus ? "en fait partie" : "en fait partie") :
        rel ? (g.from === focus ? rel.label : rel.inverse) + (g.label && g.label !== rel.label ? ` (${g.label})` : "") :
        g.label || g.kind;
      out.set(other, [...(out.get(other) || []), why]);
    }
    return [...out.entries()].map(([id, why]) => ({ e: db.entities[id], why: [...new Set(why)] })).sort((a, b) => a.e.type.localeCompare(b.e.type) || a.e.name.localeCompare(b.e.name));
  }, [db, focus]);
  return (
    <div>
      <div className="group-t">Pourquoi ces éléments ?</div>
      {!rows.length ? (
        <p className="muted small">Aucun lien pour l'instant. C'est possible : une application peut fonctionner seule, sans dépendre d'une autre.</p>
      ) : (
        <ul className="eco-why">
          {rows.slice(0, 40).map(({ e, why }) => (
            <li key={e.id}>
              <button className="link-plain" onClick={() => onOpen(e.id)}>
                {e.name}
              </button>
              <span className="muted small"> : {why.join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">Une application n'a pas besoin d'être reliée à tout : ne sont affichés que les liens renseignés dans les fiches.</p>
    </div>
  );
}
