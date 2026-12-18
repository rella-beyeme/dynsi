import React, { useEffect, useMemo, useRef, useState } from "react";
import { DEMO, api } from "../api";
import { useStore } from "../model/store";
import type { Diagram, DiagramAccess, DiagramRevision, Entity } from "../model/types";
import { canEditDiagram, shareSummary } from "../model/diagrams";
import { dynKind, importDrawio, newEquipment, renameNodes, siteOf } from "../model/infraPlan";
import { FAMILIES, KINDS, LINK_STATES, LINK_TYPES, addressingChecks, cutBy, emptyPlan, familyOf, internetPath, kindOf, kindFromEntity, linkStyle, netUsage, parseCidr, inNet, parseIpPlan, toDrawio, uid, wire } from "../model/infraNet";
import type { ILink, IMark, INet, INode, IRack, Plan } from "../model/infraNet";
import { Badge, Btn, Empty, Icon, Modal, openEntity } from "../ui/kit";
import { go } from "../ui/nav";
import { ShareModal } from "../ui/ShareModal";
import { HistoryModal, VersionModal } from "./Studio";

// =====================================================================
// Schéma d'infrastructure dans DynMapSI (maquettes A à F, validées le
// 17 décembre) : un éditeur propre à DynMapSI, dans son thème, qui garde
// le format des plans d'Atlas (Valentin) et ajoute ce que demande Lionel :
// vue logique ou physique (étages, baies), adressage relié au plan IP.
// Les équipements du plan sont des fiches du référentiel (point 67).
// =====================================================================

type Current = Diagram & { access?: DiagramAccess };
type Tab = "plan" | "liaisons" | "adressage" | "equipements";
type Sel = { t: "node" | "link" | "mark" | "rack"; id: string } | null;
type Tool = "select" | "node" | "link" | "site" | "line" | "text";
const NW = 170, NH = 52;
const SHOW_KEY = "dynmapsi.infra.afficher";

/** Enregistre le plan : les nouveaux équipements deviennent des fiches du site, puis le schéma est envoyé */
export async function saveInfraPlan(d: Current, graph: Plan, opts: { createFiches?: boolean } = {}): Promise<{ ok: boolean; error?: string; created: number }> {
  const st = useStore.getState();
  let g = graph;
  const fresh = opts.createFiches === false ? [] : newEquipment(g);
  if (fresh.length) {
    const map = new Map<string, string>();
    for (const n of fresh) {
      const e = st.upsertEntity({ type: "infra", name: n.name, f: { kind: dynKind(n.kind), status: "Actif", ...(n.ip ? { ip: n.ip.split("/")[0] } : {}), ...(d.site ? { site: d.site } : {}) } });
      map.set(n.id, e.id);
    }
    g = renameNodes(g, map) as Plan;
  }
  // Une adresse saisie sur le plan complète la fiche qui n'en a pas
  if (st.canWrite("infra") && opts.createFiches !== false) for (const n of g.nodes) {
    const e = st.db.entities[n.id];
    if (e?.type === "infra" && n.ip && !e.f.ip) st.upsertEntity({ ...e, f: { ...e.f, ip: n.ip.split("/")[0] } }, { silent: true });
  }
  let generation = (d.generation ?? 0) + 1;
  let updated = new Date().toISOString();
  if (!DEMO) {
    try {
      const r: any = await api.put(`/api/diagrams/${encodeURIComponent(d.id)}`, { name: d.name, description: d.description, kind: "infrastructure", graph: g, generation: d.generation ?? 0 });
      generation = r.generation;
      updated = r.updatedAt || updated;
    } catch (e: any) {
      return { ok: false, created: 0, error: e.status === 409 ? `${e.data?.updatedBy || "Une autre personne"} a enregistré ce plan entre-temps : rechargez la page pour voir sa version.` : e.message };
    }
  }
  st.setDiagramGraph(d.id, g, generation, updated);
  return { ok: true, created: fresh.length };
}

const loadShow = () => {
  try {
    return { ip: true, ports: false, legend: true, ...JSON.parse(localStorage.getItem(SHOW_KEY) || "{}") };
  } catch {
    return { ip: true, ports: false, legend: true };
  }
};

export function InfraEditor({ diagram }: { diagram: Current }) {
  const db = useStore((s) => s.db);
  const notify = useStore((s) => s.notify);
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const log = useStore((s) => s.log);
  const canEdit = canEditDiagram(diagram.access);
  const physical = diagram.infraView === "physique";
  const saved: Plan = (diagram.graph as Plan) || emptyPlan();
  const [draft, setDraft] = useState<Plan | null>(null);
  const editing = !!draft;
  const g: Plan = draft || saved;
  const [tab, setTab] = useState<Tab>("plan");
  const [sel, setSel] = useState<Sel>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [from, setFrom] = useState<string | null>(null);
  const [level, setLevel] = useState("");
  const [ask, setAsk] = useState<null | "impact" | "internet">(null);
  const [lightNet, setLightNet] = useState<string | null>(null);
  const [show, setShowState] = useState(loadShow);
  const [modal, setModal] = useState<null | "share" | "history" | "version" | "drawio" | "ip">(null);
  const [menu, setMenu] = useState<null | "import" | "export" | "versions">(null);
  const [busy, setBusy] = useState(false);
  const undo = useRef<Plan[]>([]);
  const redo = useRef<Plan[]>([]);
  const site = diagram.site ? db.entities[diagram.site] : undefined;

  const setShow = (k: "ip" | "ports" | "legend") => {
    const v = { ...show, [k]: !show[k] };
    setShowState(v);
    try {
      localStorage.setItem(SHOW_KEY, JSON.stringify(v));
    } catch {
      /* préférence pour la session */
    }
  };
  /** Toute modification passe par ici : historique pour Annuler / Rétablir */
  const change = (fn: (p: Plan) => void) => {
    if (!draft) return;
    undo.current.push(structuredClone(draft));
    if (undo.current.length > 80) undo.current.shift();
    redo.current = [];
    const next = structuredClone(draft);
    fn(next);
    setDraft(next);
  };
  const back = () => {
    const p = undo.current.pop();
    if (p && draft) (redo.current.push(draft), setDraft(p));
  };
  const fwd = () => {
    const p = redo.current.pop();
    if (p && draft) (undo.current.push(draft), setDraft(p));
  };
  const start = () => {
    undo.current = [];
    redo.current = [];
    setDraft(structuredClone(saved));
    setAsk(null);
  };
  const cancel = () => {
    if (undo.current.length && !window.confirm("Abandonner les modifications du plan ?")) return;
    setDraft(null);
    setTool("select");
    setFrom(null);
  };
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    const r = await saveInfraPlan(diagram, draft);
    setBusy(false);
    if (!r.ok) return notify(r.error || "Enregistrement impossible", "warn");
    log({ action: "modification", target: diagram.name, targetType: "schéma", targetId: diagram.id, detail: `Plan d'infrastructure : ${draft.nodes.length} élément(s), ${draft.links.length} liaison(s)` });
    notify(r.created ? `Plan enregistré · ${r.created} équipement(s) ajouté(s) au référentiel, rattaché(s) au site` : "Plan enregistré");
    setDraft(null);
    setTool("select");
    setFrom(null);
  };
  useEffect(() => {
    if (!editing) return;
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") (e.preventDefault(), e.shiftKey ? fwd() : back());
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") (e.preventDefault(), fwd());
      else if ((e.key === "Delete" || e.key === "Backspace") && sel) (e.preventDefault(), remove(sel));
      else if (e.key === "Escape") (setTool("select"), setFrom(null));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const remove = (s: NonNullable<Sel>) => {
    change((p) => {
      if (s.t === "node") {
        const kill = new Set([s.id, ...p.nodes.filter((n) => n.parent === s.id).map((n) => n.id)]);
        p.nodes = p.nodes.filter((n) => !kill.has(n.id));
        p.links = p.links.filter((l) => !kill.has(l.a) && !kill.has(l.b));
      } else if (s.t === "link") p.links = p.links.filter((l) => l.id !== s.id);
      else if (s.t === "mark") p.marks = (p.marks || []).filter((m) => m.id !== s.id);
      else if (s.t === "rack") {
        p.racks = (p.racks || []).filter((r) => r.id !== s.id);
        for (const n of p.nodes as INode[]) if (n.rack === s.id) (delete n.rack, delete n.u);
      }
    });
    setSel(null);
  };

  // Versions (comme les schémas applicatifs) : une copie du plan, numérotée et scellée par le serveur
  const createVersion = (comment: string, status: DiagramRevision["status"]) => {
    const prev = diagram.revisions[diagram.revisions.length - 1];
    const rev: DiagramRevision = { n: (prev?.n || 0) + 1, at: new Date().toISOString(), by: db.currentUser, comment, status, elements: [{ type: "infra-graph", graph: structuredClone(saved) }], linkedIds: saved.nodes.filter((n) => db.entities[n.id]).map((n) => n.id), sourceRevision: prev?.n };
    upsertDiagram({ ...diagram, revisions: [...diagram.revisions, rev] });
    log({ action: status === "Validée" ? "validation" : "création", target: `${diagram.name} v${rev.n}`, targetType: "schéma", targetId: diagram.id, detail: comment });
    notify(`Version ${rev.n} enregistrée (${status})`);
    setModal(null);
  };
  const restore = (r: DiagramRevision) => {
    const old = (r.elements || []).find((x: any) => x?.type === "infra-graph")?.graph;
    if (!old) return notify("Cette version ne contient pas de plan", "warn");
    undo.current = [];
    redo.current = [];
    setDraft(structuredClone(old));
    setModal(null);
    notify(`Plan de la v${r.n} chargé : vérifiez, puis « Enregistrer »`);
  };
  const setRevStatus = (n: number, s: DiagramRevision["status"]) => upsertDiagram({ ...diagram, revisions: diagram.revisions.map((r) => (r.n === n ? { ...r, status: s } : r)) });

  const download = (name: string, type: string, body: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const fileBase = (diagram.name || "plan").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase();
  const exportCsv = () => {
    const name = new Map(g.nodes.map((n) => [n.id, n.name]));
    const rows = [["Équipement A", "Port A", "IP A", "Équipement B", "Port B", "IP B", "Support", "État", "VLAN", "Note"], ...g.links.map((l) => [name.get(l.a) || "", l.pa, l.ia, name.get(l.b) || "", l.pb, l.ib, LINK_TYPES[l.type] || l.type, LINK_STATES[l.status] || l.status, l.vlan, l.note])];
    const cell = (v: string) => (/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""');
    download(`${fileBase}-liaisons.csv`, "text/csv;charset=utf-8", "\ufeff" + rows.map((r) => r.map((v) => `"${cell(String(v ?? ""))}"`).join(";")).join("\r\n"));
  };
  const printPlan = () => {
    const svg = document.querySelector(".ip-world")?.outerHTML || document.querySelector(".ip-phys")?.outerHTML;
    const w = window.open("", "_blank");
    if (!w) return notify("Autorisez l'ouverture de fenêtres pour ce site", "warn");
    const css = [...document.querySelectorAll("style,link[rel=stylesheet]")].map((n) => n.outerHTML).join("");
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${diagram.name}</title>${css}<style>body{background:#fff;padding:16px}.ip-world{position:relative!important;transform:none!important}</style></head><body><h2 style="font-family:Inter,sans-serif">${diagram.name}${site ? " · " + site.name : ""}</h2>${svg || ""}</body></html>`);
    w.document.close();
    setTimeout(() => w.print(), 400);
  };

  const counts = {
    links: g.links.length,
    nets: g.nets.length,
    nodes: g.nodes.filter((n) => !kindOf(n.kind).logical).length,
  };
  const checks = useMemo(() => addressingChecks(g), [g]);

  return (
    <div className="studio-main ip">
      <div className="studio-top ip-top">
        <span className="ip-title">{diagram.name}</span>
        <Badge color="#475467" bg="#f8fafc">Infrastructure · {physical ? "physique" : "logique"}</Badge>
        {site && !diagram.name.includes(site.name) && (
          <button className="link-plain small" onClick={() => openEntity(site.id)}>
            <Icon name="MapPin" size={13} /> {site.name}
          </button>
        )}
        {diagram.access === "owner" ? (
          <Badge color={(diagram.shares || []).length ? "#067647" : "#7c3aed"}>{(diagram.shares || []).length ? "partagé" : "privé"}</Badge>
        ) : (
          <Badge color="#0e7490">
            de {diagram.ownerName || diagram.owner} · {diagram.access === "write" ? "modification" : "consultation"}
          </Badge>
        )}
        <span className="grow" />
        {editing ? (
          <>
            <span className="ip-editing" title="Rien n'est enregistré avant « Enregistrer »">
              <i /> Modification en cours
            </span>
            <Btn small onClick={cancel}>
              Annuler
            </Btn>
            <Btn small kind="primary" icon="Check" disabled={busy} onClick={save}>
              Enregistrer
            </Btn>
          </>
        ) : (
          <>
            <div className="ip-dd">
              <Btn small icon="History" onClick={() => setMenu(menu === "versions" ? null : "versions")}>
                Versions ({diagram.revisions.length}) ▾
              </Btn>
              {menu === "versions" && (
                <div className="menu" onMouseLeave={() => setMenu(null)}>
                  <button onClick={() => (setMenu(null), setModal("history"))}>Voir l'historique</button>
                  {canEdit && <button onClick={() => (setMenu(null), setModal("version"))}>Créer une version (figer le plan actuel)</button>}
                </div>
              )}
            </div>
            {canEdit && (
              <div className="ip-dd">
                <Btn small icon="FileInput" onClick={() => setMenu(menu === "import" ? null : "import")}>
                  Importer ▾
                </Btn>
                {menu === "import" && (
                  <div className="menu" onMouseLeave={() => setMenu(null)}>
                    <button onClick={() => (setMenu(null), setModal("drawio"))}>Un fichier draw.io (remplace le plan)</button>
                    <button onClick={() => (setMenu(null), start(), setModal("ip"))}>Le plan IP (Excel, CSV)</button>
                  </div>
                )}
              </div>
            )}
            <div className="ip-dd">
              <Btn small icon="Download" onClick={() => setMenu(menu === "export" ? null : "export")}>
                Exporter ▾
              </Btn>
              {menu === "export" && (
                <div className="menu" onMouseLeave={() => setMenu(null)}>
                  <button onClick={() => (setMenu(null), download(`${fileBase}.drawio`, "application/xml", toDrawio(g, site?.name || diagram.name)))}>draw.io (une page par bloc, page Adressage)</button>
                  <button onClick={() => (setMenu(null), setTab("plan"), setTimeout(printPlan, 50))}>Imprimer ou PDF</button>
                  <button onClick={() => (setMenu(null), exportCsv())}>Liaisons (Excel, CSV)</button>
                </div>
              )}
            </div>
            {canEdit && diagram.access === "owner" && (
              <Btn small kind="primary" icon="Share2" title={shareSummary(diagram.shares)} onClick={() => setModal("share")}>
                Partager
              </Btn>
            )}
          </>
        )}
      </div>
      {!diagram.site ? (
        <div className="callout warn" style={{ margin: 16 }}>
          <Icon name="TriangleAlert" />
          <div>Ce schéma n'est rattaché à aucun site. Créez un nouveau schéma d'infrastructure en choisissant son site.</div>
        </div>
      ) : (
        <>
          <div className="ip-bar">
            <div className="ip-tabs" role="tablist" aria-label="Vues du schéma">
              {(
                [
                  ["plan", "Plan", null],
                  ["liaisons", "Liaisons", counts.links],
                  ["adressage", "Adressage", counts.nets],
                  ["equipements", "Équipements", counts.nodes],
                ] as [Tab, string, number | null][]
              ).map(([k, t, n]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                  {t}
                  {n !== null && <span className="cnt">{n}</span>}
                </button>
              ))}
            </div>
            <span className="grow" />
            {tab === "plan" && !physical && (
              <div className="ip-show">
                Afficher
                {(["ip", "ports", "legend"] as const).map((k) => (
                  <button key={k} className={show[k] ? "on" : ""} aria-pressed={!!show[k]} onClick={() => setShow(k)}>
                    {{ ip: "IP", ports: "Ports", legend: "Légende" }[k]}
                  </button>
                ))}
              </div>
            )}
            {!editing && canEdit && (
              <Btn small icon="Pencil" onClick={() => (start(), setTab("plan"))}>
                Modifier le plan
              </Btn>
            )}
          </div>
          {tab === "plan" && (
            <div className="ip-body">
            {physical ? (
              <Physical g={g} editing={editing} change={change} sel={sel} setSel={setSel} back={back} fwd={fwd} canUndo={undo.current.length > 0} canRedo={redo.current.length > 0} />
            ) : (
              <Canvas
                key={diagram.id}
                g={g}
                editing={editing}
                change={change}
                sel={sel}
                setSel={setSel}
                tool={tool}
                setTool={setTool}
                from={from}
                setFrom={setFrom}
                level={level}
                setLevel={setLevel}
                show={show}
                ask={ask}
                lightNet={lightNet}
                back={back}
                fwd={fwd}
                canUndo={undo.current.length > 0}
                canRedo={redo.current.length > 0}
                siteName={site?.name || ""}
              />
            )}
            <Side
              diagram={diagram}
              g={g}
              editing={editing}
              change={change}
              sel={sel}
              setSel={setSel}
              ask={ask}
              setAsk={setAsk}
              physical={physical}
              remove={remove}
              startLink={(id) => (setTool("link"), setFrom(id))}
              setLevel={setLevel}
              lightNet={lightNet}
              setLightNet={setLightNet}
            />
            </div>
          )}
          {tab === "liaisons" && <div className="ip-scroll"><Links g={g} onShow={(id) => (setTab("plan"), setSel({ t: "link", id }), setLevel(levelOf(g, g.links.find((l) => l.id === id)?.a)))} onCsv={exportCsv} /></div>}
          {tab === "equipements" && <div className="ip-scroll"><Devices g={g} onShow={(id) => (setTab("plan"), setSel({ t: "node", id }), setLevel(levelOf(g, id)))} /></div>}
          {tab === "adressage" && (
            <div className="ip-scroll"><Addressing
              g={g}
              editing={editing}
              canEdit={canEdit}
              change={change}
              checks={checks}
              onImport={() => (editing || start(), setModal("ip"))}
              onEdit={() => start()}
              onLight={(id) => (setLightNet(id), setTab("plan"))}
            /></div>
          )}
        </>
      )}
      {modal === "share" && <ShareModal diagram={diagram} onClose={() => setModal(null)} />}
      {modal === "history" && <HistoryModal diagram={diagram} onClose={() => setModal(null)} onRestore={canEdit ? restore : () => notify("Ce schéma est partagé avec vous en lecture seule", "warn")} onStatus={setRevStatus} />}
      {modal === "version" && <VersionModal onClose={() => setModal(null)} onSave={createVersion} linked={saved.nodes.filter((n) => db.entities[n.id]).length} issues={0} />}
      {modal === "drawio" && <ImportDrawio diagram={diagram} onClose={() => setModal(null)} onDone={(m) => (setModal(null), notify(m))} />}
      {modal === "ip" && <ImportIp onClose={() => setModal(null)} onAdd={(nets, replace) => (change((p) => (p.nets = replace ? nets : [...p.nets, ...nets])), setModal(null), setTab("adressage"), notify(`${nets.length} réseau(x) repris du plan IP : vérifiez, puis « Enregistrer »`))} />}
    </div>
  );
}

/** Le bloc (sous-plan) où s'affiche un élément */
const levelOf = (g: Plan, id?: string) => (id ? g.nodes.find((n) => n.id === id)?.parent || "" : "");

// ---------------------------------------------------------------------
// Plan logique (maquettes A et B)
// ---------------------------------------------------------------------
function Canvas(p: {
  g: Plan;
  editing: boolean;
  change: (fn: (p: Plan) => void) => void;
  sel: Sel;
  setSel: (s: Sel) => void;
  tool: Tool;
  setTool: (t: Tool) => void;
  from: string | null;
  setFrom: (s: string | null) => void;
  level: string;
  setLevel: (s: string) => void;
  show: { ip: boolean; ports: boolean; legend: boolean };
  ask: null | "impact" | "internet";
  lightNet: string | null;
  back: () => void;
  fwd: () => void;
  canUndo: boolean;
  canRedo: boolean;
  siteName: string;
}) {
  const { g, editing, change, sel, setSel, tool, setTool, from, setFrom, level, setLevel, show } = p;
  const db = useStore((s) => s.db);
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [drag, setDrag] = useState<null | { id: string; dx: number; dy: number; moved: boolean; pan?: boolean; sx?: number; sy?: number; vx?: number; vy?: number }>(null);
  const [live, setLive] = useState<{ id: string; x: number; y: number } | null>(null);
  const [lineStart, setLineStart] = useState<{ x: number; y: number } | null>(null);
  const [floor, setFloor] = useState("");
  const byId = useMemo(() => new Map(g.nodes.map((n) => [n.id, n as INode])), [g]);
  const floors = useMemo(() => [...new Set(g.nodes.filter((n) => (n.parent || "") === level).map((n) => n.floor || "").filter(Boolean))], [g, level]);
  // Ce que montre ce niveau : les éléments du site (ou du bloc ouvert), et ceux d'ailleurs reliés à eux
  const visible = g.nodes.filter((n) => (n.parent || "") === level && (!floor || !n.floor || n.floor === floor)) as INode[];
  const here = new Set(visible.map((n) => n.id));
  const shownAs = (id: string): string | null => {
    let n = byId.get(id);
    let guard = 0;
    while (n && (n.parent || "") !== level && guard++ < 12) n = n.parent ? byId.get(n.parent) : undefined;
    return n && here.has(n.id) ? n.id : null;
  };
  const extern: INode[] = [];
  const edges: { l: ILink; a: string; b: string }[] = [];
  for (const l of g.links) {
    let a = shownAs(l.a), b = shownAs(l.b);
    if (!a && !b) continue;
    if (!a || !b) {
      const out = byId.get(a ? l.b : l.a);
      if (!out || (floor && out.floor && out.floor !== floor && (out.parent || "") === level)) continue;
      if (!extern.some((x) => x.id === out.id)) extern.push(out);
      if (!a) a = out.id;
      else b = out.id;
    }
    if (a !== b) edges.push({ l, a, b });
  }
  const pos = (n: INode) => (live && live.id === n.id ? { x: live.x, y: live.y } : { x: n.x, y: n.y });
  const maxX = Math.max(0, ...visible.map((n) => n.x)), minY = Math.min(0, ...visible.map((n) => n.y));
  const pinned = new Map((g.peerPositions || []).filter((x) => x.block === level).map((x) => [x.node, x]));
  const extPos = new Map(extern.map((n, i) => [n.id, pinned.get(n.id) ? { x: pinned.get(n.id)!.x, y: pinned.get(n.id)!.y } : { x: maxX + 300, y: minY + i * 90 }]));
  const at = (id: string) => (here.has(id) ? pos(byId.get(id)!) : extPos.get(id) || { x: 0, y: 0 });

  // Mise à l'échelle sur le contenu à l'ouverture et à chaque changement de niveau
  const fit = () => {
    const el = box.current;
    if (!el) return;
    const pts = [...visible.map((n) => ({ x: n.x, y: n.y })), ...[...extPos.values()], ...(level ? [] : (g.marks || []).flatMap((m) => [{ x: m.x, y: m.y }, ...(m.kind === "line" ? [{ x: m.x2 ?? m.x, y: m.y2 ?? m.y }] : [])]))];
    if (!pts.length) return setView({ x: el.clientWidth / 2, y: 120, k: 1 });
    const x0 = Math.min(...pts.map((q) => q.x)) - NW, x1 = Math.max(...pts.map((q) => q.x)) + NW, y0 = Math.min(...pts.map((q) => q.y)) - NH * 1.5, y1 = Math.max(...pts.map((q) => q.y)) + NH * 1.5;
    const k = Math.min(1.15, Math.max(0.2, Math.min(el.clientWidth / (x1 - x0), (el.clientHeight - (show.legend ? 70 : 0)) / (y1 - y0))));
    setView({ k, x: (el.clientWidth - (x1 - x0) * k) / 2 - x0 * k, y: 16 - y0 * k });
  };
  useEffect(fit, [level, floor, g.nodes.length === 0]);
  const world = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.round((e.clientX - r.left - view.x) / view.k), y: Math.round((e.clientY - r.top - view.y) / view.k) };
  };
  const zoom = (f: number, cx?: number, cy?: number) =>
    setView((v) => {
      const el = box.current!;
      const k = Math.min(2.5, Math.max(0.15, v.k * f));
      const ox = cx ?? el.clientWidth / 2, oy = cy ?? el.clientHeight / 2;
      return { k, x: ox - ((ox - v.x) * k) / v.k, y: oy - ((oy - v.y) * k) / v.k };
    });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const w = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", w, { passive: false });
    return () => el.removeEventListener("wheel", w);
  });

  // Questions (maquette A) : ce qui est coupé, le chemin vers Internet, un réseau éclairé
  const cut = useMemo(() => (sel?.t === "node" ? new Set(cutBy(g, sel.id)) : new Set<string>()), [g, sel]);
  const path = useMemo(() => (p.ask === "internet" ? new Set(sel?.t === "node" ? internetPath(g, sel.id) : internetPath(g)) : null), [g, p.ask, sel]);
  const lit = useMemo(() => {
    const net = g.nets.find((n) => n.id === p.lightNet);
    const c = net && parseCidr(net.cidr);
    if (!net || !c) return null;
    const s = new Set<string>();
    for (const n of g.nodes) if (n.ip && inNet(n.ip, c)) s.add(n.id);
    for (const l of g.links) if ((l.ia && inNet(l.ia, c)) || (l.ib && inNet(l.ib, c)) || (net.vlan && String(l.vlan).split(/[,; ]+/).includes(String(net.vlan)))) (s.add(l.a), s.add(l.b), s.add(l.id));
    return s;
  }, [g, p.lightNet]);

  const onBgDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const w = world(e);
    if (editing && tool === "node") {
      const id = uid("u");
      change((q) => q.nodes.push({ id, name: "Nouvel équipement", kind: "switch", ip: "", x: w.x, y: w.y, ...(level ? { parent: level } : {}), ...(floor ? { floor } : {}) }));
      setSel({ t: "node", id });
      setTool("select");
      return;
    }
    if (editing && tool === "site") {
      const id = uid("u");
      change((q) => q.nodes.push({ id, name: "Autre site", kind: "siteLink", ip: "", x: w.x, y: w.y, ...(level ? { parent: level } : {}) }));
      setSel({ t: "node", id });
      setTool("select");
      return;
    }
    if (editing && tool === "text") {
      const id = uid("m");
      change((q) => (q.marks = [...(q.marks || []), { id, kind: "text", x: w.x, y: w.y, text: "Note" }]));
      setSel({ t: "mark", id });
      setTool("select");
      return;
    }
    if (editing && tool === "line") {
      if (!lineStart) return setLineStart(w);
      const id = uid("m");
      change((q) => (q.marks = [...(q.marks || []), { id, kind: "line", x: lineStart.x, y: lineStart.y, x2: w.x, y2: w.y, text: "" }]));
      setLineStart(null);
      setSel({ t: "mark", id });
      setTool("select");
      return;
    }
    setSel(null);
    setFrom(null);
    setDrag({ id: "", dx: 0, dy: 0, moved: false, pan: true, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y });
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onNodeDown = (e: React.PointerEvent, n: INode, outside: boolean) => {
    e.stopPropagation();
    if (editing && tool === "link") {
      if (!from) return setFrom(n.id);
      if (from !== n.id) {
        const id = uid("l");
        change((q) => q.links.push({ id, a: from, b: n.id, pa: "", pb: "", ia: "", ib: "", type: "cuivre", status: "averifier", vlan: "", note: "" }));
        setSel({ t: "link", id });
      }
      setFrom(null);
      setTool("select");
      return;
    }
    setSel({ t: "node", id: n.id });
    if (!editing) return;
    const w = world(e);
    const q = at(n.id);
    setDrag({ id: n.id, dx: w.x - q.x, dy: w.y - q.y, moved: false, pan: outside });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    if (drag.pan && !drag.id) return setView((v) => ({ ...v, x: drag.vx! + e.clientX - drag.sx!, y: drag.vy! + e.clientY - drag.sy! }));
    const w = world(e);
    setLive({ id: drag.id, x: Math.round((w.x - drag.dx) / 10) * 10, y: Math.round((w.y - drag.dy) / 10) * 10 });
    if (!drag.moved) setDrag({ ...drag, moved: true });
  };
  const onUp = () => {
    if (drag?.id && drag.moved && live) {
      const { id, x, y } = live;
      change((q) => {
        if (here.has(id)) {
          const n = q.nodes.find((m) => m.id === id);
          if (n) (n.x = x, n.y = y);
        } else q.peerPositions = [...(q.peerPositions || []).filter((r) => !(r.block === level && r.node === id)), { block: level, node: id, x, y }];
      });
    }
    setDrag(null);
    setLive(null);
  };

  const trail = (): INode[] => {
    const out: INode[] = [];
    for (let n = byId.get(level); n; n = n.parent ? byId.get(n.parent) : undefined) out.unshift(n);
    return out;
  };
  const portsOf = (id: string) => g.links.filter((l) => l.a === id || l.b === id).map((l) => (l.a === id ? l.pa : l.pb)).filter(Boolean);
  const card = (n: INode, outside: boolean) => {
    const f = familyOf(n.kind);
    const q = at(n.id);
    const on = (sel?.t === "node" && sel.id === n.id) || from === n.id;
    const dim = (cut.size && sel?.t === "node" && sel.id !== n.id && !cut.has(n.id)) || (path && !path.has(n.id)) || (lit && !lit.has(n.id));
    const hit = cut.has(n.id) || (path && path.has(n.id) && sel?.t !== "node") || (lit && lit.has(n.id));
    const e = db.entities[n.id];
    const ports = show.ports ? portsOf(n.id) : [];
    const sub = n.kind === "siteLink" ? `→ ${db.entities[n.targetSite || ""]?.name || "site à choisir"}` : n.kind === "bloc" ? `${g.nodes.filter((m) => m.parent === n.id).length} élément(s) · ouvrir` : kindOf(n.kind).label;
    return (
      <div
        key={n.id}
        className={`ip-card ${on ? "on" : ""} ${dim ? "dim" : ""} ${hit ? "hit" : ""} ${outside ? "out" : ""} ${n.kind === "siteLink" || n.kind === "bloc" ? "soft" : ""}`}
        style={{ left: q.x - NW / 2, top: q.y - NH / 2, borderLeftColor: f.border, cursor: editing ? (tool === "link" ? "crosshair" : "grab") : "pointer" }}
        onPointerDown={(ev) => onNodeDown(ev, n, outside)}
        onDoubleClick={() => (n.kind === "bloc" ? (setLevel(n.id), setSel(null)) : e ? openEntity(e.id) : undefined)}
        title={outside ? "Élément d'un autre bloc, relié à ce plan" : n.kind === "bloc" ? "Double-cliquez pour ouvrir le bloc" : e ? "Double-cliquez pour ouvrir la fiche" : undefined}
      >
        <b>{n.name}</b>
        <span style={{ color: f.border }}>{outside ? `${byId.get(n.parent || "")?.name || p.siteName} · ` : ""}{sub}</span>
        {show.ip && !kindOf(n.kind).logical && <small>{n.ip || <em>IP à compléter</em>}</small>}
        {ports.length > 0 && <small className="ip-ports">{ports.slice(0, 4).join(" · ")}{ports.length > 4 ? " …" : ""}</small>}
      </div>
    );
  };
  const tools: [Tool, string, string][] = [
    ["select", "MousePointer2", "Sélectionner et déplacer"],
    ["node", "SquarePlus", "Ajouter un équipement (cliquez sur le plan)"],
    ["link", "Cable", "Relier deux équipements (cliquez l'un puis l'autre)"],
    ["site", "ExternalLink", "Lien vers un autre site"],
    ["line", "SeparatorVertical", "Séparation : étage, zone (deux clics)"],
    ["text", "StickyNote", "Note sur le plan"],
  ];
  return (
    <div className="ip-stage">
      <div className="ip-canvas" ref={box} onPointerDown={onBgDown} onPointerMove={onMove} onPointerUp={onUp} style={{ cursor: editing && tool !== "select" ? "crosshair" : drag?.pan ? "grabbing" : "default" }}>
        {(level || floors.length > 0) && (
          <div className="ip-crumbs" onPointerDown={(e) => e.stopPropagation()}>
            {level && (
              <>
                <button onClick={() => setLevel("")}>{p.siteName || "Site"}</button>
                {trail().map((b) => (
                  <React.Fragment key={b.id}>
                    <span>›</span>
                    <button onClick={() => setLevel(b.id)}>{b.name}</button>
                  </React.Fragment>
                ))}
              </>
            )}
            {floors.length > 0 && (
              <span className="ip-floors">
                Étage
                <button className={!floor ? "on" : ""} onClick={() => setFloor("")}>Tous</button>
                {floors.map((f) => (
                  <button key={f} className={floor === f ? "on" : ""} onClick={() => setFloor(f)}>
                    {f}
                  </button>
                ))}
              </span>
            )}
          </div>
        )}
        <div className="ip-world" style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.k})` }}>
          <svg className="ip-svg" width="1" height="1" style={{ overflow: "visible" }}>
            {!level &&
              (g.marks || []).map((m: IMark) =>
                m.kind === "line" ? (
                  <g key={m.id} onPointerDown={(e) => (e.stopPropagation(), setSel({ t: "mark", id: m.id }))} style={{ cursor: "pointer" }}>
                    <line x1={m.x} y1={m.y} x2={m.x2} y2={m.y2} stroke={sel?.id === m.id ? "#EF3125" : "#98A2B3"} strokeWidth={sel?.id === m.id ? 2.5 : 1.5} strokeDasharray="8 6" />
                    <line x1={m.x} y1={m.y} x2={m.x2} y2={m.y2} stroke="transparent" strokeWidth={12} />
                    {m.text && (
                      <text x={((m.x + (m.x2 || m.x)) / 2) + 6} y={((m.y + (m.y2 || m.y)) / 2) - 6} className="ip-mark-t">
                        {m.text}
                      </text>
                    )}
                  </g>
                ) : null
              )}
            {edges.map(({ l, a, b }) => {
              const A = at(a), B = at(b);
              const s = linkStyle(l);
              const on = sel?.t === "link" && sel.id === l.id;
              const dim = (path && !(path.has(l.a) && path.has(l.b))) || (lit && !lit.has(l.id)) || (cut.size && !(cut.has(l.a) || cut.has(l.b) || l.a === sel?.id || l.b === sel?.id));
              const d = wire(A.x, A.y, B.x, B.y, NH);
              return (
                <g key={l.id} onPointerDown={(e) => (e.stopPropagation(), setSel({ t: "link", id: l.id }))} style={{ cursor: "pointer", opacity: dim ? 0.18 : 1 }}>
                  <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
                  <path d={d} fill="none" stroke={on ? "#EF3125" : s.stroke} strokeWidth={on ? s.width + 1.5 : s.width} strokeDasharray={s.dash || undefined} strokeLinejoin="round" />
                </g>
              );
            })}
          </svg>
          {!level &&
            (g.marks || [])
              .filter((m) => m.kind === "text")
              .map((m) => (
                <div key={m.id} className={`ip-note ${sel?.id === m.id ? "on" : ""}`} style={{ left: m.x, top: m.y }} onPointerDown={(e) => (e.stopPropagation(), setSel({ t: "mark", id: m.id }))}>
                  {m.text}
                </div>
              ))}
          {visible.map((n) => card(n, false))}
          {extern.map((n) => card(n, true))}
        </div>
        {!visible.length && (
          <div className="ip-empty">
            <Icon name="Network" size={28} />
            <b>{level ? "Ce bloc est vide" : "Le plan est vide"}</b>
            <span>{editing ? "Choisissez « Ajouter un équipement » dans la palette, puis cliquez sur le plan." : "« Modifier le plan » pour poser les équipements du site."}</span>
          </div>
        )}
        {editing && (
          <div className="ip-palette" onPointerDown={(e) => e.stopPropagation()}>
            {tools.map(([t, icon, label]) => (
              <button key={t} className={tool === t ? "on" : ""} title={label} aria-label={label} aria-pressed={tool === t} onClick={() => (setTool(t), setFrom(null), setLineStart(null))}>
                <Icon name={icon} size={17} />
              </button>
            ))}
            <i />
            <button title="Annuler (Ctrl+Z)" aria-label="Annuler" disabled={!p.canUndo} onClick={p.back}>
              <Icon name="Undo2" size={17} />
            </button>
            <button title="Rétablir (Ctrl+Y)" aria-label="Rétablir" disabled={!p.canRedo} onClick={p.fwd}>
              <Icon name="Redo2" size={17} />
            </button>
          </div>
        )}
        {editing && tool !== "select" && (
          <div className="ip-hint">
            {tool === "link" ? (from ? `Cliquez le second équipement à relier à « ${byId.get(from)?.name} »` : "Cliquez le premier équipement") : tool === "line" ? (lineStart ? "Cliquez la fin de la séparation" : "Cliquez le début de la séparation") : "Cliquez sur le plan pour poser l'élément"} · Échap pour arrêter
          </div>
        )}
        <div className="ip-zoom" onPointerDown={(e) => e.stopPropagation()}>
          <button onClick={() => zoom(1 / 1.2)} aria-label="Dézoomer">−</button>
          <span>{Math.round(view.k * 100)} %</span>
          <button onClick={() => zoom(1.2)} aria-label="Zoomer">+</button>
          <button onClick={fit} title="Tout voir" aria-label="Tout voir">
            <Icon name="Maximize" size={14} />
          </button>
        </div>
        {show.legend && (
          <div className="ip-legend" onPointerDown={(e) => e.stopPropagation()}>
            <div>
              {Object.values(FAMILIES).map((f) => (
                <span key={f.label}>
                  <i style={{ background: f.fill, borderLeftColor: f.border }} />
                  {f.label}
                </span>
              ))}
            </div>
            <div>
              {[
                ["Cuivre", "#98A2B3", ""],
                ["Fibre", "#3B8C5A", ""],
                ["Rocade", "#7F56D9", ""],
                ["Lien logique (VPN)", "#4A72B8", "6 5"],
                ["À vérifier", "#D97706", "2 4"],
              ].map(([t, c, d]) => (
                <span key={t}>
                  <svg width="24" height="6">
                    <path d="M0,3 H24" stroke={c} strokeWidth={2} strokeDasharray={d || undefined} />
                  </svg>
                  {t}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Vue physique (maquette E) : étages, baies par U, et ce qui est hors baie
// ---------------------------------------------------------------------
const UPX = 14;
function Physical(p: { g: Plan; editing: boolean; change: (fn: (p: Plan) => void) => void; sel: Sel; setSel: (s: Sel) => void; back: () => void; fwd: () => void; canUndo: boolean; canRedo: boolean }) {
  const { g, editing, change, sel, setSel } = p;
  const racks = g.racks || [];
  const floors = [...new Set([...(g.floors || []), ...racks.map((r) => r.floor || ""), ...g.nodes.map((n) => n.floor || "")].filter(Boolean))];
  const [floor, setFloor] = useState(floors[0] || "");
  const [newFloor, setNewFloor] = useState("");
  const onFloor = (x: { floor?: string }) => !floors.length || !floor || (x.floor || "") === floor || !x.floor;
  const shown = racks.filter(onFloor);
  const loose = (g.nodes as INode[]).filter((n) => !n.rack && !kindOf(n.kind).logical && n.kind !== "bloc" && onFloor(n));
  const zones = [...new Set(loose.map((n) => n.zone || ""))];
  const addRack = () => {
    const id = uid("rack");
    change((q) => (q.racks = [...(q.racks || []), { id, name: `Baie ${String.fromCharCode(65 + (q.racks || []).length)}`, floor: floor || undefined, units: 42 }]));
    setSel({ t: "rack", id });
  };
  const addNode = () => {
    const id = uid("u");
    change((q) => q.nodes.push({ id, name: "Nouvel équipement", kind: "switch", ip: "", x: 100 + q.nodes.length * 20, y: 100, ...(floor ? { floor } : {}) }));
    setSel({ t: "node", id });
  };
  return (
    <div className="ip-stage">
      <div className="ip-phys">
        <div className="ip-phys-h">
          {floors.length > 0 && <span className="muted small">Étage</span>}
          {floors.map((f) => (
            <button key={f} className={`ip-chip ${floor === f ? "on" : ""}`} onClick={() => setFloor(f)}>
              {f}
            </button>
          ))}
          {editing && (
            <span className="row gap-s">
              <input className="ip-in" placeholder="Nouvel étage" value={newFloor} onChange={(e) => setNewFloor(e.target.value)} style={{ width: 120 }} />
              <Btn small disabled={!newFloor.trim()} onClick={() => (change((q) => (q.floors = [...new Set([...(q.floors || []), newFloor.trim()])])), setFloor(newFloor.trim()), setNewFloor(""))}>
                Ajouter
              </Btn>
            </span>
          )}
          <span className="grow" />
          {editing && (
            <>
              <Btn small icon="Undo2" disabled={!p.canUndo} onClick={p.back} aria-label="Annuler" />
              <Btn small icon="Redo2" disabled={!p.canRedo} onClick={p.fwd} aria-label="Rétablir" />
              <Btn small icon="SquarePlus" onClick={addNode}>
                Équipement
              </Btn>
              <Btn small icon="Plus" onClick={addRack}>
                Baie
              </Btn>
            </>
          )}
        </div>
        <div className="ip-racks">
          {!shown.length && !loose.length && <Empty icon="Server" title="Aucune baie à cet étage">{editing ? "« Baie » pour en ajouter une, « Équipement » pour poser un matériel." : "« Modifier le plan » pour ajouter les baies et leurs équipements."}</Empty>}
          {shown.map((r) => {
            const inside = (g.nodes as INode[]).filter((n) => n.rack === r.id).sort((a, b) => (a.u || 0) - (b.u || 0));
            return (
              <div key={r.id} className={`ip-rack ${sel?.t === "rack" && sel.id === r.id ? "on" : ""}`}>
                <button className="ip-rack-h" onClick={() => setSel({ t: "rack", id: r.id })}>
                  {r.name}
                </button>
                <div className="ip-rack-b" style={{ height: r.units * UPX + 8 }} onClick={() => setSel({ t: "rack", id: r.id })}>
                  {inside.map((n) => {
                    const f = familyOf(n.kind);
                    const h = n.h || kindOf(n.kind).u || 1;
                    return (
                      <button key={n.id} className={`ip-unit ${sel?.id === n.id ? "on" : ""}`} style={{ top: 4 + ((n.u || 1) - 1) * UPX, height: h * UPX - 2, borderLeftColor: f.border, background: f.fill }} onClick={(e) => (e.stopPropagation(), setSel({ t: "node", id: n.id }))}>
                        <b>{n.name}</b>
                        <span>{h}U</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {loose.length > 0 && (
            <div className="ip-loose">
              <div className="ip-rack-h">Hors baie</div>
              {zones.map((z) => (
                <div key={z}>
                  {zones.length > 1 && <div className="muted small" style={{ margin: "6px 0 4px" }}>{z || "Sans zone"}</div>}
                  {loose
                    .filter((n) => (n.zone || "") === z)
                    .map((n) => (
                      <button key={n.id} className={`ip-loose-i ${sel?.id === n.id ? "on" : ""}`} style={{ borderLeftColor: familyOf(n.kind).border }} onClick={() => setSel({ t: "node", id: n.id })}>
                        <b>{n.name}</b>
                        <span>{[kindOf(n.kind).label, n.zone].filter(Boolean).join(" · ")}</span>
                      </button>
                    ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Panneau de droite : le site, l'élément choisi, son réglage
// ---------------------------------------------------------------------
function Side(p: { diagram: Current; g: Plan; editing: boolean; change: (fn: (p: Plan) => void) => void; sel: Sel; setSel: (s: Sel) => void; ask: null | "impact" | "internet"; setAsk: (a: null | "impact" | "internet") => void; physical: boolean; remove: (s: NonNullable<Sel>) => void; startLink: (id: string) => void; setLevel: (s: string) => void; lightNet: string | null; setLightNet: (s: string | null) => void }) {
  const { g, editing, change, sel, setSel } = p;
  const db = useStore((s) => s.db);
  const [open, setOpen] = useState(true);
  const site = p.diagram.site ? db.entities[p.diagram.site] : undefined;
  const name = (id: string) => g.nodes.find((n) => n.id === id)?.name || "?";
  const node = sel?.t === "node" ? (g.nodes.find((n) => n.id === sel.id) as INode | undefined) : undefined;
  const link = sel?.t === "link" ? g.links.find((l) => l.id === sel.id) : undefined;
  const mark = sel?.t === "mark" ? (g.marks || []).find((m) => m.id === sel.id) : undefined;
  const rack = sel?.t === "rack" ? (g.racks || []).find((r) => r.id === sel.id) : undefined;
  if (!open)
    return (
      <button className="ip-side-tab" onClick={() => setOpen(true)}>
        ‹ {node ? node.name : "Le site"}
      </button>
    );
  const setN = (k: string, v: any) => node && change((q) => Object.assign(q.nodes.find((n) => n.id === node.id)!, { [k]: v }));
  const setL = (k: keyof ILink, v: string) => link && change((q) => Object.assign(q.links.find((l) => l.id === link.id)!, { [k]: v }));
  const infra = Object.values(db.entities).filter((e) => e.type === "infra" && e.f.status !== "Décommissionné");
  const sameSite = (e: Entity) => p.diagram.site && siteOf(db, e) === p.diagram.site;
  const relink = (target: string) => {
    if (!node || !target || target === node.id) return;
    if (g.nodes.some((n) => n.id === target)) return useStore.getState().notify("Cette fiche est déjà sur le plan", "warn");
    const e = db.entities[target];
    change((q) => {
      const r = (id: string) => (id === node.id ? target : id);
      q.nodes = q.nodes.map((n) => (n.id === node.id ? { ...n, id: target, name: e?.name || n.name, kind: e ? kindFromEntity(e) : n.kind, ip: n.ip || e?.f.ip || "" } : { ...n, ...(n.parent === node.id ? { parent: target } : {}) }));
      q.links = q.links.map((l) => ({ ...l, a: r(l.a), b: r(l.b) }));
    });
    setSel({ t: "node", id: target });
  };
  const links = node ? g.links.filter((l) => l.a === node.id || l.b === node.id) : [];
  const cut = node ? cutBy(g, node.id) : [];
  const ent = node ? db.entities[node.id] : undefined;
  const otherDiagram = node?.kind === "siteLink" && node.targetSite ? useStore.getState().myDiagrams().find((d) => (d.kind || "applicatif") === "infrastructure" && d.site === node.targetSite) : undefined;
  const racks = g.racks || [];
  const kpi = (n: number | string, t: string, c?: string) => (
    <div className="ip-kpi">
      <b style={c ? { color: c } : undefined}>{n}</b>
      <span>{t}</span>
    </div>
  );

  let body: React.ReactNode;
  if (node) {
    const f = familyOf(node.kind);
    body = (
      <>
        <div className="ip-side-k">{editing ? "Équipement sélectionné" : kindOf(node.kind).label}</div>
        {editing ? (
          <>
            <label className="ip-f">
              <span>Nom</span>
              <input className="ip-in" value={node.name} onChange={(e) => setN("name", e.target.value.slice(0, 200))} />
            </label>
            <label className="ip-f">
              <span>Type</span>
              <select className="ip-in" value={node.kind} onChange={(e) => setN("kind", e.target.value)}>
                {KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            {node.kind === "siteLink" ? (
              <label className="ip-f">
                <span>Site relié</span>
                <select className="ip-in" value={node.targetSite || ""} onChange={(e) => change((q) => Object.assign(q.nodes.find((n) => n.id === node.id)!, { targetSite: e.target.value, name: db.entities[e.target.value]?.name || node.name }))}>
                  <option value="">Choisir un site</option>
                  {Object.values(db.entities)
                    .filter((e) => e.type === "site" && e.id !== p.diagram.site)
                    .sort((a, b) => a.name.localeCompare(b.name, "fr"))
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              !kindOf(node.kind).logical && (
                <>
                  <label className="ip-f">
                    <span>Adresse IP</span>
                    <input className="ip-in mono" value={node.ip} placeholder="ex. 10.0.0.1" onChange={(e) => setN("ip", e.target.value.trim().slice(0, 60))} />
                  </label>
                  <label className="ip-f">
                    <span>Fiche du référentiel</span>
                    <select className="ip-in" value={ent ? node.id : ""} onChange={(e) => relink(e.target.value)}>
                      <option value="">{node.id.startsWith("u:") ? "Nouvelle fiche, créée à l'enregistrement" : "Lier à une fiche…"}</option>
                      {[...infra.filter(sameSite), ...infra.filter((e) => !sameSite(e))].map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                          {sameSite(e) ? "" : " (autre site)"}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )
            )}
            {p.physical ? (
              <>
                <label className="ip-f">
                  <span>Baie</span>
                  <select className="ip-in" value={node.rack || ""} onChange={(e) => change((q) => Object.assign(q.nodes.find((n) => n.id === node.id)!, e.target.value ? { rack: e.target.value, u: node.u || 1, h: node.h || kindOf(node.kind).u || 1 } : { rack: undefined, u: undefined }))}>
                    <option value="">Hors baie</option>
                    {racks.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                {node.rack ? (
                  <div className="row gap-s">
                    <label className="ip-f grow">
                      <span>Position (U)</span>
                      <input className="ip-in" type="number" min={1} max={60} value={node.u || 1} onChange={(e) => setN("u", Math.max(1, Math.min(60, Number(e.target.value) || 1)))} />
                    </label>
                    <label className="ip-f grow">
                      <span>Hauteur (U)</span>
                      <input className="ip-in" type="number" min={1} max={20} value={node.h || kindOf(node.kind).u || 1} onChange={(e) => setN("h", Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
                    </label>
                  </div>
                ) : (
                  <label className="ip-f">
                    <span>Zone (pièce, open space…)</span>
                    <input className="ip-in" value={node.zone || ""} onChange={(e) => setN("zone", e.target.value.slice(0, 80))} />
                  </label>
                )}
              </>
            ) : (
              <label className="ip-f">
                <span>Étage</span>
                <input className="ip-in" value={node.floor || ""} placeholder="ex. 2e étage" onChange={(e) => setN("floor", e.target.value.slice(0, 80))} />
              </label>
            )}
          </>
        ) : (
          <>
            <div className="ip-side-n">{node.name}</div>
            <div className="small" style={{ color: f.border }}>
              {f.label}
            </div>
            {!kindOf(node.kind).logical && <div className="ip-line"><span>Adresse IP</span><b className="mono">{node.ip || "à compléter"}</b></div>}
            {node.floor && <div className="ip-line"><span>Étage</span><b>{node.floor}</b></div>}
            {ent && (
              <Btn small icon="FileText" onClick={() => openEntity(ent.id)}>
                Ouvrir la fiche
              </Btn>
            )}
            {node.kind === "bloc" && (
              <Btn small icon="FolderOpen" onClick={() => (p.setLevel(node.id), setSel(null))}>
                Ouvrir le bloc
              </Btn>
            )}
            {node.kind === "siteLink" && (otherDiagram ? <Btn small icon="ExternalLink" onClick={() => go("studio", { id: otherDiagram.id })}>Ouvrir le plan de {db.entities[node.targetSite!]?.name}</Btn> : <div className="muted small">Aucun plan de ce site n'est partagé avec vous.</div>)}
          </>
        )}
        {node.kind !== "bloc" && (
          <>
            <div className="ip-side-k" style={{ marginTop: 12 }}>
              {node.kind === "siteLink" ? "Liaisons" : "Ports"}
            </div>
            <div className="ip-ports-list">
              {!links.length && <div className="muted small" style={{ padding: "6px 10px" }}>Aucune liaison</div>}
              {links.map((l) => {
                const mine = l.a === node.id;
                return (
                  <div key={l.id} className="ip-port">
                    {editing ? <input className="ip-in sm" value={mine ? l.pa : l.pb} placeholder="port" onChange={(e) => change((q) => Object.assign(q.links.find((x) => x.id === l.id)!, { [mine ? "pa" : "pb"]: e.target.value.slice(0, 100) }))} /> : <span>{(mine ? l.pa : l.pb) || "port ?"}</span>}
                    <button className="link-plain small" onClick={() => setSel({ t: "link", id: l.id })}>
                      → {name(mine ? l.b : l.a)}
                    </button>
                  </div>
                );
              })}
            </div>
            {editing && (
              <button className="ip-add" onClick={() => p.startLink(node.id)}>
                + Relier à un autre équipement
              </button>
            )}
          </>
        )}
        {cut.length > 0 && (
          <div className="ip-cut">
            S'il tombe : <b>{cut.length} élément(s)</b> coupé(s) du reste du réseau ({cut.slice(0, 4).map(name).join(", ")}
            {cut.length > 4 ? "…" : ""}). Ils sont éclairés sur le plan.
          </div>
        )}
        {editing && (
          <button className="ip-del" onClick={() => p.remove({ t: "node", id: node.id })}>
            Retirer du plan
          </button>
        )}
      </>
    );
  } else if (link) {
    body = (
      <>
        <div className="ip-side-k">Liaison</div>
        <div className="ip-side-n">
          {name(link.a)} ↔ {name(link.b)}
        </div>
        {editing ? (
          <>
            <div className="row gap-s">
              <label className="ip-f grow">
                <span>Port de {name(link.a)}</span>
                <input className="ip-in" value={link.pa} onChange={(e) => setL("pa", e.target.value.slice(0, 100))} />
              </label>
              <label className="ip-f grow">
                <span>Port de {name(link.b)}</span>
                <input className="ip-in" value={link.pb} onChange={(e) => setL("pb", e.target.value.slice(0, 100))} />
              </label>
            </div>
            <div className="row gap-s">
              <label className="ip-f grow">
                <span>IP côté A</span>
                <input className="ip-in mono" value={link.ia} onChange={(e) => setL("ia", e.target.value.trim().slice(0, 60))} />
              </label>
              <label className="ip-f grow">
                <span>IP côté B</span>
                <input className="ip-in mono" value={link.ib} onChange={(e) => setL("ib", e.target.value.trim().slice(0, 60))} />
              </label>
            </div>
            <div className="row gap-s">
              <label className="ip-f grow">
                <span>Support</span>
                <select className="ip-in" value={link.type} onChange={(e) => setL("type", e.target.value)}>
                  {Object.entries(LINK_TYPES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ip-f grow">
                <span>État</span>
                <select className="ip-in" value={link.status} onChange={(e) => setL("status", e.target.value)}>
                  {Object.entries(LINK_STATES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="ip-f">
              <span>VLAN</span>
              <input className="ip-in" value={link.vlan} placeholder="ex. 10, 20" onChange={(e) => setL("vlan", e.target.value.slice(0, 60))} />
            </label>
            <label className="ip-f">
              <span>Note</span>
              <textarea className="ip-in" rows={2} value={link.note} onChange={(e) => setL("note", e.target.value.slice(0, 420))} />
            </label>
            <button className="ip-del" onClick={() => p.remove({ t: "link", id: link.id })}>
              Supprimer la liaison
            </button>
          </>
        ) : (
          <>
            {[
              ["Ports", [link.pa, link.pb].map((x) => x || "?").join(" ↔ ")],
              ["Adresses", [link.ia, link.ib].filter(Boolean).join(" ↔ ") || "—"],
              ["Support", LINK_TYPES[link.type] || link.type],
              ["État", LINK_STATES[link.status] || link.status],
              ["VLAN", link.vlan || "—"],
            ].map(([k, v]) => (
              <div key={k} className="ip-line">
                <span>{k}</span>
                <b>{v}</b>
              </div>
            ))}
            {link.note && <p className="small muted">{link.note}</p>}
          </>
        )}
      </>
    );
  } else if (mark) {
    body = (
      <>
        <div className="ip-side-k">{mark.kind === "line" ? "Séparation" : "Note"}</div>
        {editing ? (
          <>
            <label className="ip-f">
              <span>{mark.kind === "line" ? "Libellé (étage, zone)" : "Texte"}</span>
              <input className="ip-in" value={mark.text} onChange={(e) => change((q) => Object.assign((q.marks || []).find((m) => m.id === mark.id)!, { text: e.target.value.slice(0, 200) }))} />
            </label>
            <button className="ip-del" onClick={() => p.remove({ t: "mark", id: mark.id })}>
              Supprimer
            </button>
          </>
        ) : (
          <div className="ip-side-n">{mark.text || "—"}</div>
        )}
      </>
    );
  } else if (rack) {
    const inside = (g.nodes as INode[]).filter((n) => n.rack === rack.id);
    const used = inside.reduce((s, n) => s + (n.h || kindOf(n.kind).u || 1), 0);
    const ids = new Set(inside.map((n) => n.id));
    const out = g.links.filter((l) => ids.has(l.a) !== ids.has(l.b));
    body = (
      <>
        <div className="ip-side-k">Baie</div>
        {editing ? (
          <>
            <label className="ip-f">
              <span>Nom</span>
              <input className="ip-in" value={rack.name} onChange={(e) => change((q) => Object.assign((q.racks || []).find((r) => r.id === rack.id)!, { name: e.target.value.slice(0, 80) }))} />
            </label>
            <div className="row gap-s">
              <label className="ip-f grow">
                <span>Étage</span>
                <input className="ip-in" value={rack.floor || ""} onChange={(e) => change((q) => Object.assign((q.racks || []).find((r) => r.id === rack.id)!, { floor: e.target.value.slice(0, 80) }))} />
              </label>
              <label className="ip-f grow">
                <span>Hauteur (U)</span>
                <input className="ip-in" type="number" min={4} max={60} value={rack.units} onChange={(e) => change((q) => Object.assign((q.racks || []).find((r) => r.id === rack.id)!, { units: Math.max(4, Math.min(60, Number(e.target.value) || 42)) }))} />
              </label>
            </div>
          </>
        ) : (
          <div className="ip-side-n">{rack.name}</div>
        )}
        <div className="ip-kpis">
          {kpi(`${used} / ${rack.units}`, "U occupés")}
          {kpi(inside.length, "équipements")}
        </div>
        <div className="ip-side-k" style={{ marginTop: 12 }}>
          Câbles sortants
        </div>
        <div className="ip-ports-list">
          {!out.length && <div className="muted small" style={{ padding: "6px 10px" }}>Aucun</div>}
          {out.map((l) => {
            const mine = ids.has(l.a);
            return (
              <div key={l.id} className="ip-port">
                <span>
                  {name(mine ? l.a : l.b)}
                  {(mine ? l.pa : l.pb) ? ` · ${mine ? l.pa : l.pb}` : ""}
                </span>
                <span className="muted">→ {name(mine ? l.b : l.a)}</span>
              </div>
            );
          })}
        </div>
        {editing && (
          <button className="ip-del" onClick={() => p.remove({ t: "rack", id: rack.id })}>
            Retirer la baie (ses équipements passent hors baie)
          </button>
        )}
      </>
    );
  } else {
    const confirmed = g.links.filter((l) => l.status === "confirme" && l.type !== "virtuel").length;
    const toCheck = g.links.filter((l) => l.status !== "confirme").length;
    const others = g.nodes.filter((n) => n.kind === "siteLink");
    body = (
      <>
        <div className="ip-side-k">Le site</div>
        <div className="ip-side-n">{site?.name || "—"}</div>
        <div className="muted small">{[site?.f.kind, site?.f.city, site?.f.country].filter(Boolean).join(" · ")}</div>
        <div className="ip-kpis">
          {kpi(g.nodes.filter((n) => !kindOf(n.kind).logical).length, "équipements")}
          {kpi(g.links.length, "liaisons")}
          {kpi(confirmed, "câbles confirmés", "#067647")}
          {kpi(toCheck, "à vérifier", "#B54708")}
        </div>
        {others.length > 0 && (
          <>
            <div className="ip-side-k" style={{ marginTop: 12 }}>
              Relié à
            </div>
            {others.map((n) => {
              const via = g.links.filter((l) => l.a === n.id || l.b === n.id).map((l) => name(l.a === n.id ? l.b : l.a));
              return (
                <button key={n.id} className="ip-rel" onClick={() => setSel({ t: "node", id: n.id })}>
                  {db.entities[n.targetSite || ""]?.name || n.name}
                  {via.length > 0 && <span> · par {via.join(" et ")}</span>}
                </button>
              );
            })}
          </>
        )}
        {!p.physical && (
          <>
            <div className="ip-side-k" style={{ marginTop: 12 }}>
              Questions
            </div>
            <button className={`ip-q ${p.ask === "impact" ? "on" : ""}`} onClick={() => p.setAsk(p.ask === "impact" ? null : "impact")}>
              Si un équipement tombe, qu'est-ce qui est coupé ?
            </button>
            <button className={`ip-q ${p.ask === "internet" ? "on" : ""}`} onClick={() => p.setAsk(p.ask === "internet" ? null : "internet")}>
              Par où passe l'accès à Internet ?
            </button>
            {p.lightNet && (
              <button className="ip-q on" onClick={() => p.setLightNet(null)}>
                Réseau éclairé : {g.nets.find((n) => n.id === p.lightNet)?.name || g.nets.find((n) => n.id === p.lightNet)?.cidr} · effacer
              </button>
            )}
          </>
        )}
        <div className="ip-tip">{p.ask === "impact" ? "Cliquez un équipement : ce qui perd sa liaison avec le reste du réseau s'éclaire." : p.ask === "internet" ? (g.nodes.some((n) => n.kind === "internet") ? "Les éléments qui accèdent à Internet sont éclairés. Cliquez un équipement pour voir son chemin." : "Ajoutez un élément « Internet » au plan pour répondre.") : editing ? "Choisissez un outil dans la palette, ou cliquez un élément pour le régler." : "Cliquez un équipement pour voir sa fiche, ses ports et ce qui en dépend."}</div>
      </>
    );
  }
  return (
    <aside className="ip-side">
      <button className="ip-side-fold" onClick={() => setOpen(false)}>
        Replier ›
      </button>
      {body}
    </aside>
  );
}

// ---------------------------------------------------------------------
// Tableaux : liaisons, équipements (maquette C)
// ---------------------------------------------------------------------
function Links({ g, onShow, onCsv }: { g: Plan; onShow: (id: string) => void; onCsv: () => void }) {
  const [q, setQ] = useState("");
  const [st, setSt] = useState("");
  const name = new Map(g.nodes.map((n) => [n.id, n.name]));
  const n = q.toLowerCase();
  const rows = g.links.filter((l) => (!st || l.status === st) && (!n || [name.get(l.a), name.get(l.b), l.pa, l.pb, l.ia, l.ib, l.vlan, l.note].some((x) => String(x || "").toLowerCase().includes(n))));
  return (
    <div className="ip-table card">
      <div className="ip-table-h">
        <input className="ip-in" placeholder="Filtrer les liaisons…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 260 }} />
        {[
          ["", "Toutes", g.links.length],
          ["confirme", "Confirmées", g.links.filter((l) => l.status === "confirme").length],
          ["averifier", "À vérifier", g.links.filter((l) => l.status !== "confirme").length],
        ].map(([k, t, c]) => (
          <button key={k as string} className={`ip-chip ${st === k ? "on" : ""}`} onClick={() => setSt(k as string)}>
            {t} {c}
          </button>
        ))}
        <span className="grow" />
        <Btn small icon="Download" onClick={onCsv}>
          Exporter (Excel)
        </Btn>
      </div>
      {!rows.length ? (
        <Empty icon="Cable" title={g.links.length ? "Aucune liaison ne correspond" : "Aucune liaison sur le plan"} />
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Équipement A</th>
              <th>Équipement B</th>
              <th>Support</th>
              <th>État</th>
              <th>VLAN</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <td>
                  <b>{name.get(l.a)}</b>
                  <div className="muted small">{[l.pa || "port à compléter", l.ia].filter(Boolean).join(" · ")}</div>
                </td>
                <td>
                  <b>{name.get(l.b)}</b>
                  <div className="muted small">{[l.pb || "port à compléter", l.ib].filter(Boolean).join(" · ")}</div>
                </td>
                <td>
                  <span className="ip-pill">{LINK_TYPES[l.type] || l.type}</span>
                </td>
                <td>
                  <Badge color={l.status === "confirme" ? "#067647" : "#B54708"}>{LINK_STATES[l.status] || l.status}</Badge>
                </td>
                <td>{l.vlan || <span className="muted">—</span>}</td>
                <td style={{ textAlign: "right" }}>
                  <button className="link-plain small ip-go" onClick={() => onShow(l.id)}>
                    Voir sur le plan →
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Devices({ g, onShow }: { g: Plan; onShow: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const [q, setQ] = useState("");
  const n = q.toLowerCase();
  const parent = new Map(g.nodes.map((x) => [x.id, x.name]));
  const inv = new Map((g.inventory || []).map((i) => [i.id, i]));
  const rows = (g.nodes as INode[]).filter((x) => !kindOf(x.kind).logical && (!n || [x.name, x.ip, kindOf(x.kind).label, x.floor].some((v) => String(v || "").toLowerCase().includes(n))));
  return (
    <div className="ip-table card">
      <div className="ip-table-h">
        <input className="ip-in" placeholder="Filtrer les équipements…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 260 }} />
        <span className="muted small">{rows.length} équipement(s)</span>
      </div>
      {!rows.length ? (
        <Empty icon="Server" title="Aucun équipement" />
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Équipement</th>
              <th>Type</th>
              <th>Adresse IP</th>
              <th>Emplacement</th>
              <th>Fiche du référentiel</th>
              <th>Liaisons</th>
              {inv.size > 0 && <th>Inventaire</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => {
              const f = familyOf(x.kind);
              const e = db.entities[x.id];
              const rack = (g.racks || []).find((r) => r.id === x.rack);
              return (
                <tr key={x.id}>
                  <td>
                    <span className="ip-dot" style={{ background: f.border }} />
                    <b>{x.name}</b>
                  </td>
                  <td>{kindOf(x.kind).label}</td>
                  <td className="mono">{x.ip || <span className="muted">à compléter</span>}</td>
                  <td>{[x.floor, rack ? `${rack.name}, U${x.u || 1}` : x.zone, x.parent ? parent.get(x.parent) : ""].filter(Boolean).join(" · ") || <span className="muted">—</span>}</td>
                  <td>{e ? <button className="link-plain small" onClick={() => openEntity(e.id)}>{e.name}</button> : <span className="muted small">créée à l'enregistrement</span>}</td>
                  <td>{g.links.filter((l) => l.a === x.id || l.b === x.id).length}</td>
                  {inv.size > 0 && <td className="small">{inv.get(x.id) ? [inv.get(x.id)!.ports.length ? `${inv.get(x.id)!.ports.length} port(s)` : "", inv.get(x.id)!.ips.length ? `${inv.get(x.id)!.ips.length} adresse(s)` : "", inv.get(x.id)!.source].filter(Boolean).join(" · ") : <span className="muted">—</span>}</td>}
                  <td style={{ textAlign: "right" }}>
                    <button className="link-plain small ip-go" onClick={() => onShow(x.id)}>
                      Voir sur le plan →
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Adressage (maquette F), relié au plan IP
// ---------------------------------------------------------------------
function Addressing(p: { g: Plan; editing: boolean; canEdit: boolean; change: (fn: (p: Plan) => void) => void; checks: string[]; onImport: () => void; onEdit: () => void; onLight: (id: string) => void }) {
  const { g, editing, change } = p;
  const setNet = (id: string, k: keyof INet, v: string) => change((q) => Object.assign(q.nets.find((n) => n.id === id)!, { [k]: v }));
  const gw = (n: INet) => {
    const c = parseCidr(n.cidr);
    const dev = n.gateway ? g.nodes.find((x) => x.ip && x.ip.split("/")[0] === n.gateway) : undefined;
    return n.gateway ? `${n.gateway}${dev ? ` · ${dev.name}` : ""}` : c ? "" : "";
  };
  return (
    <div className="ip-table card">
      <div className="ip-table-h">
        <b style={{ fontSize: 15 }}>Réseaux du site</b>
        <span className="muted small">{g.nets.length ? `${g.nets.length} réseau(x)` : "aucun réseau renseigné"}</span>
        <span className="grow" />
        {p.canEdit && (
          <>
            <Btn small icon="FileInput" onClick={p.onImport}>
              Importer le plan IP (Excel)
            </Btn>
            <Btn small icon="Plus" onClick={() => (editing ? change((q) => q.nets.push({ id: uid("net"), name: "", cidr: "", vlan: "", gateway: "" } as INet)) : p.onEdit())}>
              {editing ? "Réseau" : "Modifier"}
            </Btn>
          </>
        )}
      </div>
      {!g.nets.length ? (
        <Empty icon="Network" title="Aucun réseau">Importez le plan IP du site (copié depuis Excel), ou ajoutez les réseaux un par un en mode modification.</Empty>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Réseau</th>
              <th>Plage</th>
              <th>VLAN</th>
              <th>Passerelle</th>
              <th>Équipements du plan</th>
              <th>Occupation</th>
              {editing && <th />}
            </tr>
          </thead>
          <tbody>
            {(g.nets as INet[]).map((n) => {
              const u = netUsage(g, n);
              const c = u.pct >= 80 ? "#B42318" : u.pct >= 50 ? "#C4711D" : "#3B8C5A";
              return editing ? (
                <tr key={n.id}>
                  <td><input className="ip-in" value={n.name} onChange={(e) => setNet(n.id, "name", e.target.value.slice(0, 120))} /></td>
                  <td><input className="ip-in mono" value={n.cidr} placeholder="10.0.0.0/24" onChange={(e) => setNet(n.id, "cidr", e.target.value.trim().slice(0, 60))} /></td>
                  <td><input className="ip-in" style={{ width: 70 }} value={n.vlan} onChange={(e) => setNet(n.id, "vlan", e.target.value.slice(0, 20))} /></td>
                  <td><input className="ip-in mono" value={n.gateway || ""} onChange={(e) => setNet(n.id, "gateway", e.target.value.trim().slice(0, 60))} /></td>
                  <td>{u.used.length} adresse(s)</td>
                  <td>{u.size ? `${u.pct} %` : "—"}</td>
                  <td><button className="ip-del" onClick={() => change((q) => (q.nets = q.nets.filter((x) => x.id !== n.id)))}>Retirer</button></td>
                </tr>
              ) : (
                <tr key={n.id} className="ip-net-row" onClick={() => p.onLight(n.id)} title="Éclairer ce réseau sur le plan">
                  <td><b>{n.name || <span className="muted">sans nom</span>}</b></td>
                  <td className="mono">{n.cidr}</td>
                  <td>{n.vlan || <span className="muted">—</span>}</td>
                  <td className="small">{gw(n) || <span className="muted">—</span>}</td>
                  <td title={u.used.map((x) => `${x.ip} · ${x.owner}`).join("\n")}>{u.used.length ? `${u.used.length} adresse(s)` : <span className="muted">—</span>}</td>
                  <td>
                    {u.size ? (
                      <span className="ip-occ">
                        <i>
                          <i style={{ width: `${u.pct}%`, background: c }} />
                        </i>
                        {u.used.length && !u.pct ? "< 1" : u.pct} %
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="ip-addr-foot">
        {p.checks.length > 0 && (
          <div className="ip-warn">
            <b>{p.checks.length} point(s) à vérifier</b>
            {p.checks.slice(0, 8).map((c) => (
              <div key={c}>{c}</div>
            ))}
          </div>
        )}
        {g.nets.length > 0 && !editing && <div className="ip-tip">Cliquer un réseau l'éclaire sur le plan : les équipements et les liaisons qui portent ce VLAN ou ces adresses.</div>}
      </div>
    </div>
  );
}

function ImportIp({ onClose, onAdd }: { onClose: () => void; onAdd: (nets: INet[], replace: boolean) => void }) {
  const [text, setText] = useState("");
  const [replace, setReplace] = useState(false);
  const nets = useMemo(() => parseIpPlan(text), [text]);
  const read = async (f?: File) => f && setText(await f.text());
  return (
    <Modal title="Importer le plan IP du site" onClose={onClose} wide>
      <div className="stack">
        <p className="muted small">Dans Excel, sélectionnez les lignes du site (avec l'en-tête), copiez, puis collez ici. Les colonnes reconnues : réseau ou nom, plage (a.b.c.d/nn), VLAN, passerelle. Un fichier CSV convient aussi.</p>
        <textarea className="ip-in mono" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Réseau\tPlage\tVLAN\tPasserelle\nUtilisateurs\t10.0.10.0/24\t10\t10.0.10.1"} />
        <input type="file" accept=".csv,.txt,.tsv" aria-label="Fichier CSV" onChange={(e) => read(e.target.files?.[0])} />
        {text && (
          <div className="callout">
            <Icon name="Info" />
            <div>
              {nets.length ? `${nets.length} réseau(x) reconnu(s) : ${nets.slice(0, 5).map((n) => `${n.name || "?"} (${n.cidr})`).join(", ")}${nets.length > 5 ? "…" : ""}` : "Aucune plage a.b.c.d/nn trouvée dans ce texte."}
            </div>
          </div>
        )}
        <label className="row gap-s small">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Remplacer les réseaux déjà renseignés
        </label>
        <div className="row gap-s" style={{ justifyContent: "flex-end" }}>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Check" disabled={!nets.length} onClick={() => onAdd(nets, replace)}>
            Reprendre {nets.length || ""} réseau(x)
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

/** Import draw.io (point 71) : remplace le plan du schéma par toutes les pages du fichier */
function ImportDrawio({ diagram, onClose, onDone }: { diagram: Current; onClose: () => void; onDone: (msg: string) => void }) {
  const db = useStore((s) => s.db);
  const [res, setRes] = useState<ReturnType<typeof importDrawio> | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const read = async (f?: File) => {
    if (!f) return;
    setErr("");
    try {
      setRes(importDrawio(await f.text(), db, diagram.site));
    } catch (e: any) {
      setRes(null);
      setErr(e.message);
    }
  };
  const apply = async () => {
    if (!res) return;
    setBusy(true);
    const r = await saveInfraPlan(diagram, { ...(diagram.graph || emptyPlan()), ...res.graph } as Plan);
    setBusy(false);
    if (!r.ok) return setErr(r.error || "Import impossible");
    onDone(`Plan importé : ${res.graph.nodes.length} élément(s), ${res.graph.links.length} liaison(s), ${res.graph.nets.length} réseau(x)`);
  };
  const cur = diagram.graph || emptyPlan();
  return (
    <Modal title="Importer un fichier draw.io" onClose={onClose}>
      <div className="stack">
        <p className="muted small">Toutes les pages sont reprises : la première est le plan du site, chacune des autres devient un bloc, la page « Adressage » les réseaux. Les propriétés des formes exportées d'Atlas ou de DynMapSI (type, IP, ports, VLAN, état) sont conservées.</p>
        <input type="file" accept=".drawio,.xml" aria-label="Fichier draw.io" onChange={(e) => read(e.target.files?.[0])} />
        {err && (
          <div className="callout warn">
            <Icon name="TriangleAlert" />
            <div>{err}</div>
          </div>
        )}
        {res && (
          <div className="callout">
            <Icon name="Info" />
            <div>
              {res.pages} page(s) : {res.graph.nodes.length} élément(s), {res.graph.links.length} liaison(s), {res.graph.nets.length} réseau(x).
              {res.warnings.map((w) => (
                <div key={w} className="small">
                  {w}
                </div>
              ))}
              {cur.nodes.length > 0 && (
                <div className="small">
                  <b>Le plan actuel ({cur.nodes.length} éléments) sera remplacé.</b> Créez d'abord une version pour le garder. Les fiches du référentiel ne sont pas supprimées.
                </div>
              )}
            </div>
          </div>
        )}
        <div className="row gap-s" style={{ justifyContent: "flex-end" }}>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Check" disabled={!res || busy} onClick={apply}>
            Importer
          </Btn>
        </div>
      </div>
    </Modal>
  );
}
