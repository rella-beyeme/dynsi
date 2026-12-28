import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { byType, useStore } from "../model/store";
import type { DB, Entity } from "../model/types";
import { CRIT_COLOR, TYPES } from "../model/schema";
import { allEdges, computeImpact, computeUpstream, viewToSkeleton, type GView } from "../model/graph";
import { directions } from "../model/usage";
import { byOrgOrder } from "../model/org";
import { contractCompanies } from "../model/fields";
import { isWithin, solTypes, solutionDirections, solutionInUnit, unitPath } from "../model/solution";
import { Btn, EntityPicker, Icon } from "../ui/kit";
import { go } from "../ui/nav";
import MapExplorer from "./MapExplorer";

// =====================================================================
// Cartographie (17 décembre, maquettes A, B et C validées) :
//  A. On choisit une direction (ou plusieurs directions, une société, une
//     étiquette : points 96 et 97).
//  B. Sa carte : les outils rangés en bandes selon leur type de solution
//     (AS/400, hébergé chez Dyneff, en ligne, sites, sur le poste, à préciser ; validé
//     le 17 décembre à la place des couches de la chaîne de valeur, que les
//     fiches ne renseignent pas encore), couleur selon la bande (point 13),
//     département sur chaque case, liens en flèches. Les liens vers d'autres
//     directions sont résumés (« +2 hors carte ») et se déplient (point 98).
//     Périmètre, légende et questions se replient pour laisser la place.
//  C. Les questions se posent sur la carte, en cliquant un outil : ce qui
//     tombe ensuite et l'activité touchée (point 37), ce dont il dépend, ce
//     avec quoi il est en lien.
// L'analyse par question d'origine reste ouverte depuis le menu « ⋯ » des
// fiches (adresse avec mode=…), pour un serveur, un fournisseur ou un site.
// =====================================================================

type Q = "impact" | "up" | "around";
const NONE = "À préciser";

/** Bandes de la carte, d'après les types de solution du référentiel (validé le 17 décembre) ;
 *  une fiche à plusieurs types va dans la bande de son premier type. La couleur suit la bande. */
const FAMILIES: { id: string; label: string; help: string; fill: string; border: string; match: string[] }[] = [
  { id: "as400", label: "AS/400", help: "Applications qui tournent sur l'AS400 (Gescom…).", fill: "#ECFDF3", border: "#3B8C5A", match: ["Application sur l'AS400"] },
  { id: "dyneff", label: "Hébergé chez Dyneff", help: "Outils installés sur nos serveurs : progiciels achetés, applications développées par Dyneff, briques techniques et traitements automatiques.", fill: "#F2F4F7", border: "#667085", match: ["Progiciel installé sur nos serveurs", "Application développée par Dyneff", "Brique technique ou traitement automatique"] },
  { id: "saas", label: "En ligne chez un fournisseur", help: "Applications utilisées par internet chez leur éditeur, services gérés par un prestataire et assistants IA.", fill: "#FFF4E5", border: "#C4711D", match: ["Application en ligne d'un fournisseur", "Service géré par un prestataire", "Assistant IA"] },
  { id: "web", label: "Sites et portails", help: "Sites web et plateformes publiques, comme l'INPI ou impots.gouv.", fill: "#EAF2FF", border: "#4A72B8", match: ["Site web", "Plateforme publique (service de l'État)"] },
  { id: "poste", label: "Sur le poste", help: "Logiciels installés sur l'ordinateur, fichiers Excel ou Access, équipements fournis avec leur logiciel.", fill: "#F9F5FF", border: "#7F56D9", match: ["Logiciel installé sur le poste", "Fichier Excel ou Access", "Équipement avec son logiciel"] },
  { id: "unk", label: "À préciser", help: "Fiches sans type de solution, ou avec « Je ne sais pas ». Renseignez le type dans la fiche pour ranger l'outil.", fill: "#FFFFFF", border: "#98A2B3", match: [] },
];
/** Point d'interrogation : l'explication s'affiche au survol ou au focus (validé le 17 décembre). */
const HelpTip = ({ text }: { text?: string }) =>
  text ? (
    <button type="button" className="carto-help" data-tip={text} aria-label={text} onClick={(e) => e.stopPropagation()}>
      ?
    </button>
  ) : null;
const FILIALE = { fill: "#ECFDFF", border: "#0E7490" };
const SHORT: Record<string, string> = {
  "Application sur l'AS400": "AS/400",
  "Application en ligne d'un fournisseur": "En ligne",
  "Service géré par un prestataire": "Service géré",
  "Assistant IA": "Assistant IA",
  "Site web": "Site web",
  "Plateforme publique (service de l'État)": "Site public",
  "Logiciel installé sur le poste": "Installé",
  "Progiciel installé sur nos serveurs": "Installé",
  "Application développée par Dyneff": "Développée par Dyneff",
  "Brique technique ou traitement automatique": "Traitement auto.",
  "Équipement avec son logiciel": "Équipement",
  "Fichier Excel ou Access": "Excel",
};
const family = (a: Entity) => {
  const first = solTypes(a.f).filter((x) => x !== "Je ne sais pas")[0];
  return FAMILIES.find((fm) => first && fm.match.includes(first)) || FAMILIES[FAMILIES.length - 1];
};
const typeShort = (a: Entity) => solTypes(a.f).filter((x) => x !== "Je ne sais pas").map((x) => SHORT[x] || x)[0] || "Type à préciser";

const live = (db: DB) => byType(db, "application").filter((a) => a.f.status !== "Décommissionnée");
const children = (db: DB, id: string) => Object.values(db.entities).filter((e) => e.type === "actor" && e.f.parent === id && !e.f.archived).sort(byOrgOrder);
const plural = (n: number, s: string, p = s + "s") => `${n} ${n > 1 ? p : s}`;
const layerOf = (a: Entity) => family(a).label;

/** Un outil utilisé seulement par des filiales (leurs unités ou leurs sociétés) : couleur « Filiale » */
function onlyFiliales(db: DB, a: Entity): boolean {
  const units = [a.f.ownerService, ...(a.f.userServices || [])].filter((x: string) => x && db.entities[x]);
  const filUnit = (id: string) => {
    for (let u: Entity | undefined = db.entities[id]; u; u = u.f.parent ? db.entities[u.f.parent] : undefined) if (u.f.filiale) return true;
    return false;
  };
  const filCompanies = new Set(Object.values(db.entities).filter((e) => e.type === "actor" && e.f.filiale && e.f.company).map((e) => e.f.company));
  const ents = a.f.userEntities || [];
  if (!units.length && !ents.length) return false;
  return units.every(filUnit) && ents.every((c: string) => filCompanies.has(c));
}

interface Link {
  from: string; // l'outil qui fournit
  to: string; // l'outil qui en a besoin
  label: string;
}
/** Liens entre outils, dans le sens où une panne se propage : de celui qui fournit à celui qui en a besoin. */
function appLinks(db: DB): Link[] {
  const isApp = (id?: string) => !!id && db.entities[id]?.type === "application";
  const m = new Map<string, Link>();
  const add = (from: string, to: string, label: string) => {
    if (from === to || !isApp(from) || !isApp(to)) return;
    const k = `${from}>${to}`;
    const cur = m.get(k);
    if (cur) {
      if (label && !cur.label.split(", ").includes(label)) cur.label = [cur.label, label].filter(Boolean).join(", ");
    } else m.set(k, { from, to, label });
  };
  for (const r of db.relations) if (r.kind === "depends_on") add(r.to, r.from, r.role === "Saisie à la main" ? "ressaisi à la main" : "");
  for (const e of Object.values(db.entities)) {
    if (e.type === "flow" && e.f.status !== "Décommissionné" && e.f.source && e.f.target) {
      if (e.f.via && isApp(e.f.via)) (add(e.f.source, e.f.via, e.name), add(e.f.via, e.f.target, e.name));
      else add(e.f.source, e.f.target, e.name);
    }
    if (e.type === "application" && e.f.parentSolution) add(e.f.parentSolution, e.id, "module");
  }
  return [...m.values()];
}

/** Serveurs qui hébergent un outil (fiche ou liens) */
function servers(db: DB, a: Entity): Entity[] {
  const ids = new Set<string>([...(a.f.hostedOn || []), ...db.relations.filter((r) => r.kind === "hosted_on" && r.from === a.id).map((r) => r.to)]);
  return [...ids].map((id) => db.entities[id]).filter(Boolean);
}

export default function Carto({ params, onOpen }: { params: Record<string, string>; onOpen: (id: string) => void }) {
  // Analyse détaillée par question (menu « ⋯ » des fiches) : serveurs, fournisseurs, sites
  if (params.mode) return <MapExplorer params={params} onOpen={onOpen} />;
  if (params.u) return <UnitMap params={params} onOpen={onOpen} />;
  return <Directions />;
}

// ---------------------------------------------------------------------
// A. Les directions
// ---------------------------------------------------------------------
function Directions() {
  const db = useStore((s) => s.db);
  const apps = useMemo(() => live(db), [db]);
  const count = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of apps) if (!a.f.allCompany) for (const d of solutionDirections(db, a)) m.set(d, (m.get(d) || 0) + 1);
    return m;
  }, [db, apps]);
  const [multi, setMulti] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const allTags = useMemo(() => [...new Set(apps.flatMap((a) => (Array.isArray(a.f.tags) ? a.f.tags : [])))].sort((a, b) => a.localeCompare(b, "fr")), [apps]);
  const openMulti = () => {
    const u = [...sel, ...tags.map((t) => `tag:${t}`)];
    if (u.length) go("carto", { u: u.join(",") });
  };
  return (
    <div className="page carto-home">
      <div>
        <h1>Cartographie</h1>
        <p className="muted">
          Choisissez une direction : ses outils s'affichent rangés par type (AS/400, hébergé chez Dyneff, en ligne, sites, sur le poste). Les questions (ce qui tombe, ce dont il dépend, ce avec quoi il est en lien) se posent ensuite sur la carte, en cliquant un outil.
        </p>
      </div>
      <div className="carto-dirs">
        {directions(db).map((d) => {
          const n = count.get(d.id) || 0;
          return (
            <button key={d.id} type="button" className="carto-dir" onClick={() => go("carto", { u: d.id })} title={`Voir la carte : ${d.name}`}>
              <b>{d.name}</b>
              <span className="muted small">
                {d.f.manager ? `${d.f.manager} · ` : ""}
                {n ? plural(n, "outil") : "aucun outil déclaré"}
              </span>
            </button>
          );
        })}
      </div>
      {!multi ? (
        <button type="button" className="link carto-multi-link" onClick={() => setMulti(true)}>
          Plusieurs directions, une société ou une étiquette (ex. GazElec + natGAS) ›
        </button>
      ) : (
        <div className="card card-b carto-multi">
          <div className="row gap-s wrap">
            <div className="grow">
              <EntityPicker value={sel} multiple types={["actor"]} kinds={["Direction", "Département", "Équipe", "Service", "Société du groupe"]} placeholder="Directions, services ou sociétés…" onChange={(v: string[]) => setSel(v)} />
            </div>
            <Btn kind="primary" onClick={openMulti} disabled={!sel.length && !tags.length}>
              Voir la carte
            </Btn>
            <Btn kind="ghost" onClick={() => setMulti(false)}>
              Annuler
            </Btn>
          </div>
          {allTags.length > 0 && (
            <div className="row gap-s wrap mt-s">
              <span className="muted small">Étiquettes :</span>
              {allTags.map((t) => (
                <button key={t} type="button" className={`chip ${tags.includes(t) ? "on" : ""}`} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>
                  <Icon name="Tag" size={12} /> {t}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// B et C. La carte, et les questions posées dessus
// ---------------------------------------------------------------------
const CW = 176;
const CH0 = 58;
const GX = 40;
const GY = 26;
const LABEL_W = 200;
const PAD = 12;

function UnitMap({ params, onOpen }: { params: Record<string, string>; onOpen: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const notify = useStore((s) => s.notify);
  const scopeIds = (params.u || "").split(",").filter(Boolean);
  const units = scopeIds.filter((id) => !id.startsWith("tag:") && db.entities[id]);
  const tags = scopeIds.filter((id) => id.startsWith("tag:")).map((id) => id.slice(4));
  const focus = params.f && db.entities[params.f] ? params.f : undefined;
  const q = (["impact", "up", "around"] as Q[]).includes(params.q as Q) ? (params.q as Q) : undefined;
  const dep = params.dep && db.entities[params.dep] ? params.dep : undefined;
  const set = (p: Record<string, string | undefined>) => go("carto", { u: params.u, f: focus, q, dep, links: params.links, srv: params.srv, ...p });
  const setScope = (ids: string[]) => go("carto", ids.length ? { u: ids.join(",") } : {});
  const showLinks = params.links !== "0";
  const showSrv = params.srv === "1";

  // Panneaux repliables : périmètre et légende à gauche, questions à droite (choix gardé dans le navigateur)
  const [fold, setFold] = useState<{ side: boolean; legend: boolean }>(() => {
    try {
      return { side: true, legend: false, ...JSON.parse(localStorage.getItem("dynmapsi.carto.panneaux") || "{}") };
    } catch {
      return { side: true, legend: false };
    }
  });
  const toggle = (k: "side" | "legend") =>
    setFold((h) => {
      const n = { ...h, [k]: !h[k] };
      try {
        localStorage.setItem("dynmapsi.carto.panneaux", JSON.stringify(n));
      } catch {
        /* stockage indisponible : le choix vaut pour cette visite */
      }
      return n;
    });
  const [panelOpen, setPanelOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState("");
  // Liens hors carte dépliés (point 98)
  const [expanded, setExpanded] = useState<string[]>([]);

  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(1000);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [params.u]);

  const links = useMemo(() => appLinks(db), [db]);
  const apps = useMemo(() => live(db), [db]);
  const label = [...units.map((id) => db.entities[id].name), ...tags.map((t) => `« ${t} »`)].join(" + ");
  // Départements du périmètre, pour le filtre (une seule direction choisie)
  const depOptions = units.length === 1 ? children(db, units[0]) : [];
  const inScope = (a: Entity) =>
    units.some((u) => {
      if (db.entities[u]?.f.kind === "Société du groupe") return (a.f.userEntities || []).includes(u) || contractCompanies(a.f).includes(u);
      return !a.f.allCompany && solutionInUnit(db, a, u);
    }) || (tags.length > 0 && Array.isArray(a.f.tags) && a.f.tags.some((t: string) => tags.includes(t)));

  const answer = useMemo(() => {
    if (!focus || !q) return null;
    if (q === "impact") {
      const r = computeImpact(db, focus, 8);
      return { levels: r.impacted, actors: r.actors };
    }
    if (q === "up") return { levels: computeUpstream(db, focus, 8), actors: [] as ReturnType<typeof computeImpact>["actors"] };
    const lv = new Map<string, { level: number; via?: string; reason?: string }>([[focus, { level: 0 }]]);
    for (const e of allEdges(db)) {
      if (e.kind === "parent") continue;
      const other = e.from === focus ? e.to : e.to === focus ? e.from : undefined;
      if (other && db.entities[other] && !lv.has(other)) lv.set(other, { level: 1, reason: e.label });
    }
    for (const l of links) {
      const other = l.from === focus ? l.to : l.to === focus ? l.from : undefined;
      if (other && !lv.has(other)) lv.set(other, { level: 1, reason: l.label });
    }
    return { levels: lv, actors: [] as ReturnType<typeof computeImpact>["actors"] };
  }, [db, focus, q, links]);

  const layout = useMemo(() => {
    const inMap = apps.filter((a) => inScope(a) && (!dep || solutionInUnit(db, a, dep)));
    const scope = new Set(inMap.map((a) => a.id));
    // Liens vers des outils hors de la carte : résumés sur la case, dépliables
    const outside = new Map<string, Set<string>>();
    const addOut = (k: string, v: string) => outside.set(k, new Set([...(outside.get(k) || []), v]));
    for (const l of links) {
      if (scope.has(l.from) && !scope.has(l.to)) addOut(l.from, l.to);
      if (scope.has(l.to) && !scope.has(l.from)) addOut(l.to, l.from);
    }
    const shownOutside = new Set<string>();
    for (const id of expanded) for (const o of outside.get(id) || []) shownOutside.add(o);
    // La question fait apparaître ce qu'elle touche, même hors de la carte
    if (answer) for (const [id, v] of answer.levels) if (db.entities[id]?.type === "application" && !scope.has(id) && db.entities[id].f.status !== "Décommissionnée" && v.level >= 0) shownOutside.add(id);
    const all = [...inMap, ...[...shownOutside].map((id) => db.entities[id]).filter(Boolean)];
    const shownIds = new Set(all.map((a) => a.id));
    // Une bande par groupe de types, « À préciser » en dernier
    const layers = FAMILIES.map((f) => f.label);
    const deg = new Map<string, number>();
    for (const l of links) if (shownIds.has(l.from) && shownIds.has(l.to)) (deg.set(l.from, (deg.get(l.from) || 0) + 1), deg.set(l.to, (deg.get(l.to) || 0) + 1));
    const cols = Math.max(1, Math.floor((W - LABEL_W - 2 * PAD + GX) / (CW + GX)));
    // Placement : un outil lié se met dans la colonne de son voisin déjà placé, pour des flèches droites
    const colOf = new Map<string, number>();
    const rowsOf = new Map<string, Map<number, number>>(); // couche -> colonne -> nombre de cases
    const slot = new Map<string, { col: number; row: number }>();
    const order = [...all].sort((a, b) => (deg.get(b.id) || 0) - (deg.get(a.id) || 0) || a.name.localeCompare(b.name, "fr"));
    const neighbours = (id: string) => links.filter((l) => l.from === id || l.to === id).map((l) => (l.from === id ? l.to : l.from));
    for (const a of order) {
      const L = layerOf(a);
      const occ = rowsOf.get(L) || new Map<number, number>();
      const want = neighbours(a.id).map((n) => colOf.get(n)).filter((c): c is number => c !== undefined);
      let col = want.find((c) => !occ.get(c));
      if (col === undefined) {
        for (let c = 0; c < cols; c++) if (!occ.get(c)) { col = c; break; }
      }
      if (col === undefined) col = [...Array(cols).keys()].sort((x, y) => (occ.get(x) || 0) - (occ.get(y) || 0))[0];
      slot.set(a.id, { col, row: occ.get(col) || 0 });
      occ.set(col, (occ.get(col) || 0) + 1);
      rowsOf.set(L, occ);
      colOf.set(a.id, col);
    }
    const CH = showSrv ? CH0 + 16 : CH0;
    const pos = new Map<string, { x: number; y: number; w: number; h: number }>();
    const bands: { name: string; y: number; h: number; n: number }[] = [];
    let y = 0;
    for (const L of layers) {
      const occ = rowsOf.get(L);
      const n = all.filter((a) => layerOf(a) === L).length;
      if (L === NONE && !n) continue;
      const rows = occ ? Math.max(...occ.values()) : 0;
      const h = rows ? 20 + rows * CH + (rows - 1) * GY : 46;
      for (const a of all) if (layerOf(a) === L) {
        const s = slot.get(a.id)!;
        pos.set(a.id, { x: LABEL_W + PAD + s.col * (CW + GX), y: y + 10 + s.row * (CH + GY), w: CW, h: CH });
      }
      bands.push({ name: L, y, h, n });
      y += h + 6;
    }
    const shown = links.filter((l) => pos.has(l.from) && pos.has(l.to));
    return { inMap, scope, outside, shownOutside, pos, bands, shown, height: Math.max(y, 100), CH };
  }, [db, apps, params.u, dep, links, expanded, answer, W, showSrv]);

  const deptOf = (a: Entity) => {
    // Département(s) du périmètre cités dans la fiche, en clair sur la case
    const kids = units.flatMap((u) => children(db, u));
    const names = kids.filter((k) => [a.f.ownerService, ...(a.f.userServices || [])].some((x: string) => x && isWithin(db, x, k.id)) || (k.f.filiale && k.f.company && (a.f.userEntities || []).includes(k.f.company))).map((k) => k.name);
    return names.slice(0, 2).join(", ") + (names.length > 2 ? "…" : "");
  };
  const fx = focus ? db.entities[focus] : undefined;
  const lvl = (id: string) => answer?.levels.get(id)?.level;
  const state = (id: string) => {
    if (!answer) return id === focus ? "sel" : "";
    const l = lvl(id);
    if (l === 0) return "src";
    if (l === 1) return "direct";
    if (l !== undefined) return "indirect";
    return "dim";
  };
  const hot = (l: Link) => {
    if (!answer) return focus ? l.from === focus || l.to === focus : false;
    const a = answer.levels.get(l.from), b = answer.levels.get(l.to);
    if (!a || !b) return false;
    if (q === "impact") return b.via === l.from;
    if (q === "up") return a.via === l.to;
    return l.from === focus || l.to === focus;
  };
  const boxes = [...layout.pos.values()];
  const hits = answer ? [...answer.levels].filter(([id, v]) => v.level > 0 && db.entities[id]) : [];
  const direct = hits.filter(([, v]) => v.level === 1);
  const indirect = hits.filter(([, v]) => v.level > 1);
  const hiddenOut = fx ? [...(layout.outside.get(fx.id) || [])].filter((id) => !layout.pos.has(id)) : [];
  const revenue = (e: Entity) => [e.f.revenueImpact && e.f.revenueImpact !== "Je ne sais pas" ? e.f.revenueImpact : "", e.f.revenueNote || ""].filter(Boolean).join(" – ");
  const touchedApps = fx && q === "impact" ? [fx, ...hits.map(([id]) => db.entities[id]).filter((e) => e.type === "application")] : [];
  const activity = touchedApps.filter((e) => revenue(e));
  const teams = answer && q === "impact" ? [...new Set(answer.actors.filter((x) => x.actor.type === "actor").map((x) => x.actor.name))] : [];
  const groupByType = (list: [string, any][]) => {
    const m = new Map<string, string[]>();
    for (const [id] of list) m.set(db.entities[id].type, [...(m.get(db.entities[id].type) || []), id]);
    return [...m];
  };
  const linkName = (id: string) => {
    const l = links.find((x) => (x.from === focus && x.to === id) || (x.to === focus && x.from === id));
    return l?.label ? ` (${l.label})` : "";
  };
  const QBTN: [Q, string][] = fx
    ? [
        ["impact", `Si ${fx.name} s'arrête, qu'est-ce qui tombe ensuite ?`],
        ["up", `De quoi ${fx.name} dépend-elle ?`],
        ["around", `Avec quoi ${fx.name} est-elle en lien ?`],
      ]
    : [];

  const toSchema = () => {
    const view: GView = { nodes: [], edges: [], lanes: [] };
    for (const b of layout.bands) view.lanes!.push({ label: b.name, y: b.y, h: b.h + 6, color: "#64748b" });
    for (const [id, p] of layout.pos) view.nodes.push({ id, e: db.entities[id], x: p.x, y: p.y, w: p.w, h: p.h });
    for (const l of layout.shown) view.edges.push({ id: `${l.from}>${l.to}`, from: l.from, to: l.to, kind: "flow", label: l.label });
    const id = `dgm-${Date.now().toString(36)}`;
    upsertDiagram({ id, name: `Cartographie : ${label}`.slice(0, 200), description: "Créé depuis la cartographie", kind: "applicatif", elements: [], updatedAt: new Date().toISOString(), updatedBy: db.currentUser, revisions: [], pendingSkeleton: viewToSkeleton(view) } as any);
    notify("Schéma créé, privé : modifiez-le librement, la cartographie reste à jour de son côté");
    go("studio", { id });
  };

  const f2 = filter.trim().toLowerCase();
  const tree = useMemo(() => {
    const out: { e: Entity; depth: number }[] = [];
    const open = new Set<string>();
    for (const u of units) for (let a: Entity | undefined = db.entities[u]; a; a = a.f.parent ? db.entities[a.f.parent] : undefined) open.add(a.id);
    const walk = (id: string, depth: number) => {
      for (const k of children(db, id)) {
        out.push({ e: k, depth });
        if (open.has(k.id)) walk(k.id, depth + 1);
      }
    };
    for (const d of directions(db)) {
      out.push({ e: d, depth: 0 });
      if (open.has(d.id)) walk(d.id, 1);
    }
    return out;
  }, [db, params.u]);
  const treeShown = f2 ? Object.values(db.entities).filter((e) => e.type === "actor" && !e.f.archived && ["Direction", "Département", "Équipe"].includes(e.f.kind) && unitPath(db, e.id).toLowerCase().includes(f2)).slice(0, 40).map((e) => ({ e, depth: 0 })) : tree;

  const showPanel = !!fx && panelOpen;
  return (
    <div className={`carto ${fold.side ? "" : "with-side"}`}>
      <div className="carto-tabs no-print">
        <button type="button" className={fold.side ? "" : "on"} onClick={() => toggle("side")} title="Choisir un autre périmètre">
          <span>Périmètre</span>
        </button>
        <button type="button" className={fold.legend ? "" : "on"} onClick={() => toggle("legend")} title="Afficher ou masquer la légende">
          <span>Légende</span>
        </button>
      </div>
      {!fold.side && (
        <aside className="carto-side no-print">
          <button className="link" onClick={() => go("carto")}>
            ← Toutes les directions
          </button>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Direction, département, filiale…" />
          <div className="carto-tree">
            {treeShown.map(({ e, depth }) => (
              <button key={e.id} type="button" className={`ct-row ${units.includes(e.id) ? "on" : ""} ${depth === 0 ? "top" : ""}`} style={{ paddingLeft: 8 + depth * 14 }} onClick={() => (setFilter(""), go("carto", { u: e.id }))} title={unitPath(db, e.id)}>
                {e.name}
                {e.f.filiale && <span className="ct-tag fil">filiale</span>}
              </button>
            ))}
          </div>
        </aside>
      )}

      <main className="carto-main">
        <div className="carto-bar no-print">
          <button type="button" className="icon-btn" title="Toutes les directions" aria-label="Toutes les directions" onClick={() => go("carto")}>
            <Icon name="ArrowLeft" size={16} />
          </button>
          <b className="carto-title">Carte de la direction</b>
          <span className="grow" />
          <label className="small">
            <input type="checkbox" checked={showLinks} onChange={(e) => set({ links: e.target.checked ? undefined : "0" })} /> Liens
          </label>
          <label className="small">
            <input type="checkbox" checked={showSrv} onChange={(e) => set({ srv: e.target.checked ? "1" : undefined })} /> Serveurs
          </label>
          <Btn small icon="Printer" onClick={() => window.print()} title="Imprimer ou enregistrer en PDF, avec la légende">
            Exporter en PDF
          </Btn>
          <Btn small kind="primary" icon="PenTool" onClick={toSchema} disabled={!layout.pos.size} title="Une copie modifiable dans Schémas, privée">
            Créer un schéma modifiable
          </Btn>
        </div>
        <div className="carto-scope no-print">
          <span className="lbl">Périmètre :</span>
          {units.map((id) => (
            <span key={id} className="carto-pill">
              {db.entities[id].name}
              {db.entities[id].f.manager ? ` · ${db.entities[id].f.manager}` : ""}
              <button type="button" aria-label={`Retirer ${db.entities[id].name}`} onClick={() => setScope(scopeIds.filter((x) => x !== id))}>
                ×
              </button>
            </span>
          ))}
          {tags.map((t) => (
            <span key={t} className="carto-pill tag">
              « {t} »
              <button type="button" aria-label={`Retirer l'étiquette ${t}`} onClick={() => setScope(scopeIds.filter((x) => x !== `tag:${t}`))}>
                ×
              </button>
            </span>
          ))}
          {adding ? (
            <span className="carto-add">
              <EntityPicker value={undefined} types={["actor"]} kinds={["Direction", "Département", "Équipe", "Service", "Société du groupe"]} placeholder="Direction, service ou société…" onChange={(id: string) => id && (setAdding(false), setScope([...scopeIds, id]))} />
            </span>
          ) : (
            <button type="button" className="carto-pill add" onClick={() => setAdding(true)}>
              + direction, service, société ou étiquette
            </button>
          )}
          <span className="grow" />
          {depOptions.length > 0 && (
            <label className="small muted">
              Départements :{" "}
              <select value={dep || ""} onChange={(e) => set({ dep: e.target.value || undefined, f: undefined, q: undefined })}>
                <option value="">tous</option>
                {depOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {!fold.legend && (
          <ul className="carto-legend no-print">
            {FAMILIES.map((fm) => (
              <li key={fm.id}>
                <span style={{ background: fm.fill, borderColor: fm.border }} /> {fm.label}
                <HelpTip text={fm.help} />
              </li>
            ))}
            <li>
              <span style={{ background: FILIALE.fill, borderColor: FILIALE.border }} /> Filiale
              <HelpTip text="Outil utilisé seulement par des filiales de cette direction." />
            </li>
            <li>
              <span style={{ background: "#fff", borderColor: "#98A2B3", borderStyle: "dashed" }} /> Autre direction
              <HelpTip text="Outil d'une autre direction, affiché parce qu'il est lié à un outil de cette carte." />
            </li>
            <li className="muted">· flèche : va vers l'outil qui en a besoin · pastille : criticité</li>
          </ul>
        )}
        <h2 className="print-only">Carte : {label}</h2>

        <div className="carto-canvas" ref={box}>
          {!layout.inMap.length && (
            <div className="card card-b muted">Aucun outil n'est encore rattaché à ce périmètre. Les fiches où il est propriétaire ou utilisateur apparaîtront ici.</div>
          )}
          <div className="carto-stage" style={{ height: layout.height }} onClick={(e) => e.target === e.currentTarget && focus && set({ f: undefined, q: undefined })}>
            {layout.bands.map((b, i) => (
              <div key={b.name} className={`carto-band ${i % 2 ? "odd" : ""} ${b.name === NONE ? "none" : ""}`} style={{ top: b.y, height: b.h }}>
                <span className="carto-band-h">
                  {b.name}
                  <HelpTip text={FAMILIES.find((fm) => fm.label === b.name)?.help} />
                  {b.name === NONE && <span className="muted"> · type à renseigner dans la fiche</span>}
                </span>
              </div>
            ))}
            <svg className="carto-svg" width="100%" height={layout.height}>
              <defs>
                {["n", "h", "o"].map((k) => (
                  <marker key={k} id={`cm-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0 0 L10 5 L0 10 z" fill={k === "h" ? "#D92D20" : k === "o" ? "#DC6803" : "#98A2B3"} />
                  </marker>
                ))}
              </defs>
              {layout.shown.map((l, i) => {
                const on = hot(l);
                if (!showLinks && !on) return null;
                const a = layout.pos.get(l.from)!, b = layout.pos.get(l.to)!;
                const ind = on && answer && q !== "around" && (lvl(q === "impact" ? l.to : l.from) || 0) > 1;
                const col = on ? (ind ? "#DC6803" : "#D92D20") : "#98A2B3";
                const [d, mx, my] = path(a, b, boxes, i);
                return (
                  <g key={`${l.from}>${l.to}`} opacity={(answer || focus) && !on ? 0.3 : 1}>
                    <path d={d} fill="none" stroke={col} strokeWidth={on ? 2.2 : 1.4} strokeLinejoin="round" markerEnd={`url(#cm-${on ? (ind ? "o" : "h") : "n"})`} />
                    {l.label && (
                      <text x={mx} y={my - 4} textAnchor="middle" className="carto-elabel" fill={on ? col : "#475467"}>
                        {l.label.length > 26 ? l.label.slice(0, 25) + "…" : l.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            {[...layout.pos].map(([id, p]) => {
              const a = db.entities[id];
              const other = !layout.scope.has(id);
              const fm = family(a);
              const fil = !other && onlyFiliales(db, a);
              const out = layout.outside.get(id);
              const hidden = out ? [...out].filter((o) => !layout.pos.has(o)).length : 0;
              const st = state(id);
              const extra = other ? (a.f.allCompany ? "Toute l'entreprise" : solutionDirections(db, a).map((d) => db.entities[d]?.name).filter(Boolean).join(", ") || "Autre direction") : deptOf(a);
              const srv = showSrv ? servers(db, a) : [];
              return (
                <div key={id} className="ccard-wrap" style={{ left: p.x, top: p.y, width: p.w, height: p.h }}>
                  <button
                    type="button"
                    className={`ccard ${st} ${other ? "other" : ""}`}
                    style={{ background: fil ? FILIALE.fill : fm.fill, borderColor: fil ? FILIALE.border : fm.border }}
                    onClick={() => (setPanelOpen(true), focus === id ? (!q && set({ f: undefined })) : set({ f: id, q: undefined }))}
                    onDoubleClick={() => onOpen(id)}
                    title={`${a.name} · ${typeShort(a)}${extra ? ` · ${extra}` : ""}\nClic : poser une question · double-clic : la fiche`}
                  >
                    {a.f.criticality && CRIT_COLOR[a.f.criticality] && <i className="ccard-crit" style={{ background: CRIT_COLOR[a.f.criticality] }} title={`Criticité ${a.f.criticality}`} />}
                    <b>{a.name}</b>
                    <span className="ccard-s">
                      {fil ? "Filiale" : typeShort(a)}
                      {extra ? ` · ${extra}` : ""}
                    </span>
                    {showSrv && <span className="ccard-s">{srv.length ? `▣ ${srv.map((s) => s.name).join(", ")}` : "serveur non renseigné"}</span>}
                  </button>
                  {hidden > 0 && (
                    <button type="button" className="ccard-out" title="Liens vers des outils hors de cette carte : cliquer pour les afficher" onClick={() => setExpanded(expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id])}>
                      +{hidden} hors carte
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <p className="muted small no-print">Les liens viennent des fiches (ce dont un outil a besoin, échanges de données). Double-cliquez un outil pour ouvrir sa fiche.</p>
        </div>
      </main>

      {fx && !panelOpen && (
        <button type="button" className="carto-qtab no-print" onClick={() => setPanelOpen(true)}>
          <span>Questions</span>
        </button>
      )}
      {showPanel && (
        <aside className="carto-panel no-print">
          <button type="button" className="carto-fold" onClick={() => setPanelOpen(false)}>
            Replier ›
          </button>
          {!q ? (
            <>
              <div className="group-t">Outil choisi</div>
              <div className="carto-big">{fx!.name}</div>
              <div className="small">
                {typeShort(fx!)}
                {fx!.f.criticality ? (
                  <>
                    {" "}· criticité <b>{fx!.f.criticality}</b>
                  </>
                ) : null}
                {revenue(fx!) && (
                  <>
                    <br />
                    Activité qui en dépend : {revenue(fx!)}
                  </>
                )}
              </div>
              <div className="group-t mt-s">Questions, sur cette carte</div>
            </>
          ) : (
            <>
              <div className="group-t carto-qtitle">{QBTN.find(([k]) => k === q)?.[1]}</div>
              <div className="carto-big">{hits.length ? plural(hits.length, q === "impact" ? "élément touché" : "élément", q === "impact" ? "éléments touchés" : "éléments") : "Rien d'après les fiches"}</div>
              {!hits.length && <div className="muted small">Aucun lien n'est renseigné. Complétez la fiche : ce dont l'outil a besoin, les échanges de données, les serveurs.</div>}
              {direct.length > 0 && (
                <div className="small">
                  <i className="lg-dot" style={{ background: "#D92D20" }} /> <b>{q === "around" ? "En lien direct" : "Directement"}</b>
                  {groupByType(direct).map(([t, ids]) => (
                    <div key={t} className="carto-list">
                      <span className="muted">{TYPES[t as keyof typeof TYPES]?.plural} : </span>
                      {ids.map((id, i) => (
                        <React.Fragment key={id}>
                          {i > 0 && ", "}
                          <button className="link" onClick={() => onOpen(id)}>
                            {db.entities[id].name}
                          </button>
                          {linkName(id)}
                        </React.Fragment>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              {indirect.length > 0 && (
                <div className="small">
                  <i className="lg-dot" style={{ background: "#DC6803" }} /> <b>Par ricochet</b>
                  <div className="carto-list">
                    {indirect.map(([id, v], i) => (
                      <React.Fragment key={id}>
                        {i > 0 && ", "}
                        <button className="link" onClick={() => onOpen(id)}>
                          {db.entities[id].name}
                        </button>
                        {v.via && db.entities[v.via] && v.via !== focus ? <span className="muted"> (via {db.entities[v.via].name})</span> : null}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              )}
              {q === "impact" && (
                <>
                  <div className="group-t mt-s">Activité touchée</div>
                  <div className="small">
                    {activity.length ? (
                      activity.map((e) => (
                        <div key={e.id}>
                          <b>{e.name}</b> – {revenue(e)}
                        </div>
                      ))
                    ) : (
                      <span className="muted">Non renseignée dans les fiches (« Chiffre d'affaires qui en dépend »).</span>
                    )}
                  </div>
                  {teams.length > 0 && (
                    <>
                      <div className="group-t mt-s">Équipes à prévenir</div>
                      <div className="small">{teams.join(", ")}</div>
                    </>
                  )}
                </>
              )}
              <div className="group-t mt-s">Questions</div>
            </>
          )}
          {hiddenOut.length > 0 && (
            <div className="small">
              <span className="muted">Hors de cette carte : </span>
              {plural(hiddenOut.length, "outil lié", "outils liés")}.{" "}
              <button className="link" onClick={() => setExpanded([...expanded, fx!.id])}>
                Les afficher
              </button>
            </div>
          )}
          {/* Retour de Guilhem (23 décembre) : la vue des liens, amont et aval, en un clic */}
          {["application", "infra", "data"].includes(fx!.type) && (
            <Btn small icon="Share2" className="carto-links" onClick={() => go("carto", { mode: "liens", focus: fx!.id, sens: "both" })}>
              Voir ses liens (amont et aval)
            </Btn>
          )}
          {/* Les trois questions restent toujours proposées ; celle en cours est marquée (commentaire du 17 décembre) */}
          {QBTN.map(([k, t]) => (
            <button key={k} type="button" aria-pressed={k === q} className={`carto-q ${k === q ? "on" : ""} ${!q && k === "impact" ? "carto-q-main" : ""}`} onClick={() => set({ q: k })}>
              {t}
            </button>
          ))}
          {!q && <div className="muted small">La réponse s'affiche sur la carte elle-même.</div>}
          <span className="grow" />
          {q === "impact" && (
            <Btn small icon="Mail" onClick={() => go("carto", { mode: "impact", focus, back: focus })} title="L'analyse complète, avec le message pour prévenir les équipes">
              Préparer le message aux équipes
            </Btn>
          )}
          <Btn small icon="Eye" onClick={() => onOpen(fx!.id)}>
            Ouvrir la fiche
          </Btn>
          <Btn small kind="ghost" onClick={() => set({ f: undefined, q: undefined })}>
            {q ? "Effacer la question" : "Désélectionner"}
          </Btn>
        </aside>
      )}
    </div>
  );
}

type Box = { x: number; y: number; w: number; h: number };
/** Tracé d'une flèche entre deux cases, à angles droits comme dans draw.io : horizontale entre deux voisines,
 *  sinon par l'espace entre les lignes et les colonnes, pour ne jamais traverser une autre case.
 *  Renvoie aussi l'endroit du libellé. */
function path(a: Box, b: Box, all: Box[], k = 0): [string, number, number] {
  const G = 3;
  const off = ((k % 3) - 1) * 5;
  const cx = (r: Box) => r.x + r.w / 2;
  const sameRow = Math.abs(a.y - b.y) < 4;
  const between = (r: Box) => r !== a && r !== b;
  if (sameRow) {
    const ltr = b.x > a.x;
    const y = a.y + a.h / 2;
    const blocked = all.some((r) => between(r) && Math.abs(r.y - a.y) < 4 && r.x > Math.min(a.x, b.x) && r.x < Math.max(a.x, b.x));
    if (!blocked) {
      const x1 = ltr ? a.x + a.w + G : a.x - G, x2 = ltr ? b.x - G : b.x + b.w + G;
      return [`M ${x1} ${y + off} L ${x2} ${y + off}`, (x1 + x2) / 2, y + off];
    }
    const top = a.y - 8 + off;
    return [`M ${cx(a)} ${a.y - G} L ${cx(a)} ${top} L ${cx(b)} ${top} L ${cx(b)} ${b.y - G}`, (cx(a) + cx(b)) / 2, top];
  }
  const down = b.y > a.y;
  const sx = cx(a) + off, ex = cx(b) + off;
  const sy = down ? a.y + a.h + G : a.y - G;
  const ey = down ? b.y - G : b.y + b.h + G;
  const yA = down ? a.y + a.h + 10 + off : a.y - 10 + off;
  const yB = down ? b.y - 9 + off : b.y + b.h + 10 + off;
  const sameCol = Math.abs(a.x - b.x) < 4;
  if (sameCol) {
    const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
    const blocked = all.some((r) => between(r) && Math.abs(r.x - a.x) < 4 && r.y > lo && r.y < hi);
    if (!blocked) return [`M ${sx} ${sy} L ${ex} ${ey}`, sx, (sy + ey) / 2];
    const gx = a.x + a.w + GX / 2 + off;
    return [`M ${sx} ${sy} L ${sx} ${yA} L ${gx} ${yA} L ${gx} ${yB} L ${ex} ${yB} L ${ex} ${ey}`, gx, (yA + yB) / 2];
  }
  const gx = (b.x > a.x ? b.x - GX / 2 : b.x + b.w + GX / 2) + off;
  const d = `M ${sx} ${sy} L ${sx} ${yA} L ${gx} ${yA} L ${gx} ${yB} L ${ex} ${yB} L ${ex} ${ey}`;
  return [d, (sx + gx) / 2, yA];
}
