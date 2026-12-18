// =====================================================================
// Import draw.io → schéma applicatif (Excalidraw), fidèle au dessin
// d'origine (retour de François, 16 décembre) :
// - positions absolues : une forme dans un conteneur (zone en pointillé,
//   groupe, légende) a des coordonnées relatives à son parent ;
// - formes enveloppées dans <object>/<UserObject> (formes avec propriétés) ;
// - zones : cadre sans fond, titre en haut à gauche, pointillé conservé ;
// - connecteurs orthogonaux avec leurs points de passage et leurs points
//   de sortie et d'entrée ; libellés portés par la flèche ou par une
//   étiquette enfant ; flèches à une ou deux pointes, sans pointe ;
// - tailles et couleurs de texte, alignements, pointillés, épaisseurs ;
// - toutes les pages, l'une sous l'autre, titrées.
// Rendu net : sans effet « dessiné à la main », police Helvetica.
// =====================================================================

const HELVETICA = 2;
const ROUGH = 0;

type Style = Record<string, string>;
interface Cell {
  id: string;
  parent: string;
  value: string;
  style: Style;
  vertex: boolean;
  edge: boolean;
  source?: string;
  target?: string;
  geo?: Element | null;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const parseStyle = (s: string): Style => {
  const o: Style = {};
  for (const part of (s || "").split(";")) {
    if (!part) continue;
    const i = part.indexOf("=");
    if (i < 0) o[part] = "1";
    else o[part.slice(0, i)] = part.slice(i + 1);
  }
  return o;
};
const color = (v?: string, dflt?: string) => (!v || v === "none" ? dflt : v === "default" ? dflt : /^#[0-9a-f]{3,8}$/i.test(v) ? v : dflt);
const num = (v: any, d = 0) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? d : Number(v));

function plain(html: string): string {
  const t = document.createElement("div");
  t.innerHTML = (html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(div|p|li)>/gi, "\n");
  return (t.textContent || "").replace(/ /g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

async function inflate(b64: string) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const ds = new (window as any).DecompressionStream("deflate-raw");
  const out = await new Response(new Blob([bin]).stream().pipeThrough(ds)).text();
  return decodeURIComponent(out);
}

/** Les pages du fichier : [nom, mxGraphModel] */
async function pagesOf(xml: string): Promise<[string, Element][]> {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  if (doc.querySelector("parsererror")) throw new Error("Fichier draw.io illisible");
  const direct = doc.documentElement.tagName === "mxGraphModel" ? doc.documentElement : null;
  if (direct) return [["Page 1", direct]];
  const out: [string, Element][] = [];
  for (const d of [...doc.querySelectorAll("diagram")]) {
    let model = d.querySelector("mxGraphModel");
    if (!model && d.textContent?.trim()) model = new DOMParser().parseFromString(await inflate(d.textContent.trim()), "text/xml").querySelector("mxGraphModel");
    if (model) out.push([d.getAttribute("name") || `Page ${out.length + 1}`, model]);
  }
  if (!out.length) throw new Error("Aucun diagramme trouvé dans le fichier");
  return out;
}

function cellsOf(model: Element): Map<string, Cell> {
  const root = model.querySelector("root");
  const map = new Map<string, Cell>();
  for (const el of [...(root?.children || [])]) {
    const wrapped = el.tagName === "object" || el.tagName === "UserObject";
    const c = wrapped ? el.querySelector("mxCell") : el.tagName === "mxCell" ? el : null;
    if (!c) continue;
    const id = (wrapped ? el.getAttribute("id") : c.getAttribute("id")) || "";
    if (!id) continue;
    map.set(id, {
      id,
      parent: c.getAttribute("parent") || "",
      value: wrapped ? el.getAttribute("label") || "" : c.getAttribute("value") || "",
      style: parseStyle(c.getAttribute("style") || ""),
      vertex: c.getAttribute("vertex") === "1",
      edge: c.getAttribute("edge") === "1",
      source: c.getAttribute("source") || undefined,
      target: c.getAttribute("target") || undefined,
      geo: c.querySelector("mxGeometry"),
    });
  }
  return map;
}

/** Conversion d'une page ; ox, oy : coin haut gauche où la poser */
function convertPage(cells: Map<string, Cell>, ox: number, oy: number, prefix: string): { sk: any[]; box: Box } {
  // Origine absolue de chaque cellule : on additionne les positions des parents (conteneurs)
  const absCache = new Map<string, { x: number; y: number }>();
  const abs = (id: string, depth = 0): { x: number; y: number } => {
    if (absCache.has(id)) return absCache.get(id)!;
    const c = cells.get(id);
    let r = { x: 0, y: 0 };
    if (c && c.vertex && c.geo && depth < 30) {
      const p = abs(c.parent, depth + 1);
      r = { x: p.x + num(c.geo.getAttribute("x")), y: p.y + num(c.geo.getAttribute("y")) };
    }
    absCache.set(id, r);
    return r;
  };
  const box = (c: Cell): Box => {
    const p = abs(c.id);
    return { x: p.x, y: p.y, w: num(c.geo?.getAttribute("width"), 120), h: num(c.geo?.getAttribute("height"), 60) };
  };
  const hasChildren = new Set([...cells.values()].filter((c) => c.vertex).map((c) => c.parent));
  const isEdgeLabel = (c: Cell) => c.vertex && cells.get(c.parent)?.edge;

  // Limites de la page, pour la poser en (ox, oy)
  const vs = [...cells.values()].filter((c) => c.vertex && c.geo && !isEdgeLabel(c));
  const all = vs.map(box);
  const minX = all.length ? Math.min(...all.map((b) => b.x)) : 0;
  const minY = all.length ? Math.min(...all.map((b) => b.y)) : 0;
  const dx = ox - minX,
    dy = oy - minY;
  const X = (x: number) => Math.round(x + dx),
    Y = (y: number) => Math.round(y + dy);

  const zones: any[] = [],
    shapes: any[] = [],
    arrows: any[] = [],
    texts: any[] = [];
  const rects = new Map<string, Box>();
  const sid = (id: string) => `${prefix}${id}`;

  // Un cran au-dessus de draw.io : le texte reste lisible quand on voit toute la carte
  const textStyle = (s: Style, dflt = 12) => ({
    fontSize: Math.max(12, Math.round(num(s.fontSize, dflt) + 2)),
    fontFamily: HELVETICA,
    strokeColor: color(s.fontColor, "#1e1e1e"),
  });

  for (const c of vs) {
    const s = c.style;
    const b = box(c);
    const x = X(b.x),
      y = Y(b.y);
    const text = plain(c.value);
    const dashed = s.dashed === "1";
    const stroke = color(s.strokeColor, s.strokeColor === "none" ? "transparent" : "#1e1e1e")!;
    const fill = color(s.fillColor, "transparent")!;
    const ts = textStyle(s);
    // Texte libre
    if ("text" in s || s.shape === "text" || (s.strokeColor === "none" && s.fillColor === "none" && !hasChildren.has(c.id))) {
      if (text) {
        const hText = ts.fontSize * 1.25 * text.split("\n").length;
        const ty = s.verticalAlign === "top" ? y : s.verticalAlign === "bottom" ? y + b.h - hText : y + (b.h - hText) / 2;
        const align = s.align === "left" ? "left" : s.align === "right" ? "right" : "center";
        // Un texte centré l'est dans sa boîte : on le pose au centre et on laisse Excalidraw l'aligner
        texts.push({ type: "text", x: align === "center" ? x + b.w / 2 - (text.split("\n").reduce((m, l) => Math.max(m, l.length), 0) * ts.fontSize * 0.55) / 2 : align === "right" ? x + b.w / 2 : x, y: Math.round(ty), text, ...ts, textAlign: align, roughness: ROUGH });
      }
      continue;
    }
    // Zone (conteneur, groupe, couloir) : cadre seul, titre en haut à gauche
    const zone = hasChildren.has(c.id) || s.container === "1" || "swimlane" in s || s.shape === "swimlane" || "group" in s;
    if (zone) {
      if (!("group" in s) || stroke !== "transparent")
        zones.push({ type: "rectangle", id: sid(c.id), x, y, width: Math.round(b.w), height: Math.round(b.h), strokeColor: stroke === "transparent" ? "#9ca3af" : stroke, backgroundColor: fill === "#ffffff" ? "transparent" : fill, fillStyle: "solid", strokeStyle: dashed || stroke === "transparent" ? "dashed" : "solid", strokeWidth: 1, roughness: ROUGH, roundness: s.rounded === "1" ? { type: 3 } : null, opacity: 100 });
      if (text) texts.push({ type: "text", x: x + num(s.spacingLeft, 8), y: y + 6, text, ...ts, fontSize: Math.max(ts.fontSize, 12), strokeColor: color(s.fontColor, "#475569"), textAlign: "left", roughness: ROUGH });
      continue;
    }
    rects.set(c.id, b);
    const kind = s.shape === "ellipse" || "ellipse" in s ? "ellipse" : s.shape === "rhombus" || "rhombus" in s ? "diamond" : "rectangle";
    const center = (s.align || "center") === "center" && (s.verticalAlign || "middle") === "middle";
    shapes.push({
      type: kind,
      id: sid(c.id),
      x,
      y,
      width: Math.round(b.w),
      height: Math.round(b.h),
      backgroundColor: fill,
      strokeColor: stroke === "transparent" ? "#9ca3af" : stroke,
      strokeStyle: dashed ? "dashed" : "solid",
      strokeWidth: Math.max(1, Math.min(4, num(s.strokeWidth, 1))),
      fillStyle: "solid",
      roughness: ROUGH,
      roundness: s.rounded === "1" ? { type: 3 } : null,
      ...(text && center ? { label: { text, ...ts, textAlign: "center", verticalAlign: "middle" } } : {}),
    });
    if (text && !center) texts.push({ type: "text", x: x + 6, y: y + (s.verticalAlign === "top" ? 4 : b.h / 2 - ts.fontSize), text, ...ts, textAlign: s.align === "right" ? "right" : "left", roughness: ROUGH });
  }

  // Connecteurs
  const labelOf = new Map<string, string[]>();
  for (const c of cells.values()) if (isEdgeLabel(c) && plain(c.value)) labelOf.set(c.parent, [...(labelOf.get(c.parent) || []), plain(c.value)]);
  for (const c of cells.values()) {
    if (!c.edge) continue;
    const s = c.style;
    const sb = c.source ? rects.get(c.source) || (cells.get(c.source) ? box(cells.get(c.source)!) : undefined) : undefined;
    const tb = c.target ? rects.get(c.target) || (cells.get(c.target) ? box(cells.get(c.target)!) : undefined) : undefined;
    const par = abs(c.parent);
    const pt = (el: Element | null | undefined) => (el ? { x: par.x + num(el.getAttribute("x")), y: par.y + num(el.getAttribute("y")) } : undefined);
    const way = [...(c.geo?.querySelectorAll('Array[as="points"] > mxPoint') || [])].map((p) => pt(p)!);
    const sp = pt(c.geo?.querySelector('mxPoint[as="sourcePoint"]'));
    const tp = pt(c.geo?.querySelector('mxPoint[as="targetPoint"]'));
    if (!(sb || sp) || !(tb || tp)) continue;
    const ortho = (s.edgeStyle || "").includes("orthogonal") || s.edgeStyle === "elbowEdgeStyle";
    const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    // Point d'accroche sur le bord, vers le point suivant (comme draw.io)
    const port = (b: Box, toward: { x: number; y: number }, fx?: string, fy?: string) => {
      if (fx !== undefined && fy !== undefined) return { x: b.x + num(fx) * b.w, y: b.y + num(fy) * b.h };
      const c0 = center(b);
      if (toward.x >= b.x && toward.x <= b.x + b.w) return { x: toward.x, y: toward.y < c0.y ? b.y : b.y + b.h };
      if (toward.y >= b.y && toward.y <= b.y + b.h) return { x: toward.x < c0.x ? b.x : b.x + b.w, y: toward.y };
      const ddx = toward.x - c0.x,
        ddy = toward.y - c0.y;
      if (Math.abs(ddx) * b.h > Math.abs(ddy) * b.w) return { x: ddx > 0 ? b.x + b.w : b.x, y: c0.y };
      return { x: c0.x, y: ddy > 0 ? b.y + b.h : b.y };
    };
    const firstTarget = way[0] || (tb ? center(tb) : tp!);
    const start = sb ? port(sb, firstTarget, s.exitX, s.exitY) : sp!;
    const lastFrom = way[way.length - 1] || start;
    const end = tb ? port(tb, lastFrom, s.entryX, s.entryY) : tp!;
    let path = [start, ...way, end];
    // Connecteur orthogonal : on ajoute les coudes pour n'avoir que des segments droits
    if (ortho) {
      const out = [path[0]];
      for (let i = 1; i < path.length; i++) {
        const p = out[out.length - 1],
          q = path[i];
        if (Math.abs(p.x - q.x) > 1 && Math.abs(p.y - q.y) > 1) {
          const horizontalFirst = i === 1 && sb ? p.y > sb.y + 1 && p.y < sb.y + sb.h - 1 : Math.abs(q.x - p.x) > Math.abs(q.y - p.y);
          out.push(horizontalFirst ? { x: (p.x + q.x) / 2, y: p.y } : { x: p.x, y: (p.y + q.y) / 2 }, horizontalFirst ? { x: (p.x + q.x) / 2, y: q.y } : { x: q.x, y: (p.y + q.y) / 2 });
        }
        out.push(q);
      }
      path = out.filter((p, i, a) => i === 0 || Math.abs(p.x - a[i - 1].x) > 0.5 || Math.abs(p.y - a[i - 1].y) > 0.5);
    }
    const x0 = X(path[0].x),
      y0 = Y(path[0].y);
    const pts = path.map((p) => [Math.round(X(p.x) - x0), Math.round(Y(p.y) - y0)]);
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    const label = [plain(c.value), ...(labelOf.get(c.id) || [])].filter(Boolean).join(" ");
    const head = (v?: string, dflt: string | null = "arrow") => (v === undefined ? dflt : v === "none" || v === "" ? null : "arrow");
    arrows.push({
      type: "arrow",
      x: x0,
      y: y0,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      points: pts,
      ...(c.source && rects.has(c.source) ? { start: { id: sid(c.source) } } : {}),
      ...(c.target && rects.has(c.target) ? { end: { id: sid(c.target) } } : {}),
      startArrowhead: head(s.startArrow, null),
      endArrowhead: head(s.endArrow),
      strokeColor: color(s.strokeColor, "#475569"),
      strokeStyle: s.dashed === "1" ? "dashed" : "solid",
      strokeWidth: Math.max(1, Math.min(4, num(s.strokeWidth, 1))),
      roughness: ROUGH,
      roundness: null,
      ...(label ? { label: { text: label, fontSize: Math.max(10, num(s.fontSize, 10) + 1), fontFamily: HELVETICA, strokeColor: color(s.fontColor, "#334155") } } : {}),
    });
  }
  const maxX = all.length ? Math.max(...all.map((b) => b.x + b.w)) : minX;
  const maxY = all.length ? Math.max(...all.map((b) => b.y + b.h)) : minY;
  return { sk: [...zones, ...shapes, ...arrows, ...texts], box: { x: ox, y: oy, w: maxX - minX, h: maxY - minY } };
}

/** Toutes les pages, l'une sous l'autre ; un titre par page s'il y en a plusieurs */
export async function drawioToSkeleton(xml: string, ox = 0, oy = 0): Promise<any[]> {
  const pages = await pagesOf(xml);
  const out: any[] = [];
  let y = oy;
  pages.forEach(([name, model], i) => {
    if (pages.length > 1) out.push({ type: "text", x: ox, y, text: name, fontSize: 20, fontFamily: HELVETICA, strokeColor: "#0f172a", roughness: ROUGH });
    const { sk, box } = convertPage(cellsOf(model), ox, y + (pages.length > 1 ? 40 : 0), `dio${i}-`);
    out.push(...sk);
    y = box.y + box.h + 120;
  });
  return out;
}

// ---------------------------------------------------------------------
// Bibliothèque « Cartographie Dyneff » : les formes de la légende des
// schémas draw.io, prêtes à poser (panneau Bibliothèque d'Excalidraw)
// ---------------------------------------------------------------------
const box1 = (text: string, bg: string, stroke: string, dashed = false) => [
  { type: "rectangle", x: 0, y: 0, width: 180, height: 60, backgroundColor: bg, strokeColor: stroke, fillStyle: "solid", strokeStyle: dashed ? "dashed" : "solid", roughness: ROUGH, roundness: null, label: { text, fontSize: 13, fontFamily: HELVETICA } },
];
export const DYNEFF_LIBRARY: [string, any[]][] = [
  ["Application AS/400 Dyneff (iSeries)", box1("Application AS/400", "#d5e8d4", "#82b366")],
  ["Application SaaS (chez l'éditeur)", box1("Application SaaS", "#ffe6cc", "#d79b00")],
  ["Site web, intranet ou fichier", box1("Site web / fichier", "#dae8fc", "#6c8ebf")],
  ["Partenaire ou organisme externe", box1("Partenaire externe", "#f5f5f5", "#666666")],
  ["Autre application", box1("Application", "#ffffff", "#1e1e1e")],
  ["Application cible ou en construction", box1("Application cible", "#ffffff", "#1e1e1e", true)],
  [
    "Zone fonctionnelle",
    [
      { type: "rectangle", x: 0, y: 0, width: 420, height: 240, backgroundColor: "transparent", strokeColor: "#9ca3af", strokeStyle: "dashed", roughness: ROUGH, roundness: { type: 3 } },
      { type: "text", x: 10, y: 8, text: "Zone fonctionnelle", fontSize: 13, fontFamily: HELVETICA, strokeColor: "#475569", roughness: ROUGH },
    ],
  ],
];
