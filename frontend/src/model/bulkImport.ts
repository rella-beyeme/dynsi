// =====================================================================
// Déclarer en liste : lecture d'une liste d'outils (21 décembre).
// - collée depuis Excel (colonnes séparées par des tabulations, cellules
//   entre guillemets quand elles contiennent un retour à la ligne) ;
// - ou un fichier .xlsx, au format du modèle d'import DynMapSI.
// Une ligne d'en-tête reconnue donne le sens de chaque colonne ; sans
// en-tête : nom, éditeur, puis « oui » / « non » (comme avant).
// =====================================================================
import { unzipSync, strFromU8 } from "fflate";
import { SOLUTION_TYPES, PUBLIC_TYPE } from "./schema";

export const normKey = (s: string) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export type Col = "name" | "editor" | "type" | "purpose" | "link" | "testLink" | "otherLinks" | "usedBy" | "used" | "reporter" | "date" | "note";

/** Noms de colonnes reconnus (modèle DynMapSI, et fichiers déjà remplis comme celui de Dyneff Espagne) */
const HEADERS: [Col, string[]][] = [
  ["name", ["outil", "nom", "nom de l outil", "application", "application acces", "solution", "logiciel"]],
  ["editor", ["editeur", "fournisseur", "editeur fournisseur"]],
  ["type", ["type de solution", "type", "categorie", "categoria"]],
  ["purpose", ["a quoi ca sert", "a quoi elle sert", "description", "descripcion", "usage", "a quoi sert l outil"]],
  ["testLink", ["lien test", "lien de test", "url test", "adresse de test"]],
  ["link", ["lien production", "lien", "url", "url contact", "adresse web", "adresse", "lien de l outil"]],
  ["otherLinks", ["autres liens", "autres pages", "autres adresses"]],
  ["usedBy", ["utilise par", "utilises par", "direction", "direction ou societe", "service", "societe"]],
  ["used", ["on l utilise", "on l utilise oui non", "utilise"]],
  ["reporter", ["signale par", "declare par", "declarant", "contact"]],
  ["date", ["date", "date email", "date de declaration"]],
  ["note", ["remarque", "remarques", "commentaire", "notes"]],
];

export function headerMap(cells: string[]): Partial<Record<Col, number>> | null {
  const map: Partial<Record<Col, number>> = {};
  // D'abord les noms exacts, puis ceux suivis d'une précision (« Outil (obligatoire) »)
  for (const exact of [true, false])
    cells.forEach((c, i) => {
      const k = normKey(c);
      if (!k || Object.values(map).includes(i)) return;
      for (const [col, names] of HEADERS)
        if (map[col] === undefined && names.some((n) => (exact ? k === n : k.startsWith(n + " ")))) return void (map[col] = i);
    });
  // Un en-tête n'est retenu que s'il nomme la colonne des outils et au moins une autre
  return map.name !== undefined && Object.keys(map).length >= 2 ? map : null;
}

/** Texte collé depuis Excel : tabulations, guillemets autour des cellules à plusieurs lignes */
export function parseTSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false,
    start = true;
  const s = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') (cell += '"'), i++;
        else q = false;
      } else cell += ch;
    } else if (ch === '"' && start) (q = true), (start = false);
    else if (ch === "\t") row.push(cell), (cell = ""), (start = true);
    else if (ch === "\n") row.push(cell), rows.push(row), (row = []), (cell = ""), (start = true);
    else (cell += ch), (start = false);
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c));
}

/** Première feuille d'un .xlsx (ou la feuille « Outils » du modèle), en lignes de texte */
export function readXlsx(buf: ArrayBuffer): string[][] {
  const z = unzipSync(new Uint8Array(buf));
  const get = (p: string) => (z[p] ? strFromU8(z[p]) : "");
  const dec = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");
  const shared = [...get("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => dec([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  // La feuille « Outils » si elle existe, sinon la première
  const wb = get("xl/workbook.xml");
  const rels = get("xl/_rels/workbook.xml.rels");
  const sheets = [...wb.matchAll(/<sheet\b[^>]*\bname="([^"]*)"[^>]*\br:id="([^"]*)"/g)].map((m) => ({ name: dec(m[1]), rid: m[2] }));
  const pick = sheets.find((s) => normKey(s.name) === "outils") || sheets[0];
  let path = "xl/worksheets/sheet1.xml";
  if (pick) {
    const t = new RegExp(`<Relationship\\b[^>]*\\bId="${pick.rid}"[^>]*\\bTarget="([^"]*)"`).exec(rels) || new RegExp(`<Relationship\\b[^>]*\\bTarget="([^"]*)"[^>]*\\bId="${pick.rid}"`).exec(rels);
    if (t) path = t[1].startsWith("/") ? t[1].slice(1) : `xl/${t[1].replace(/^\.\//, "")}`;
  }
  const xml = get(path);
  const colIdx = (ref: string) => [...(ref.match(/^[A-Z]+/)?.[0] || "A")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const out: string[][] = [];
  for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1] || "";
      const t = /\bt="([^"]*)"/.exec(attrs)?.[1];
      const s = /\bs="(\d+)"/.exec(attrs)?.[1];
      const body = c[2] || "";
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let val = "";
      if (t === "s") val = shared[+(v || 0)] ?? "";
      else if (t === "inlineStr") val = dec([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(""));
      else if (v !== undefined) {
        val = dec(v);
        // Nombre de style date (numéros de jours Excel) : affiché en jj/mm/aaaa
        if (s && /^\d{5}(\.\d+)?$/.test(val)) {
          const d = new Date(Date.UTC(1899, 11, 30) + Math.round(parseFloat(val) * 86400000));
          if (d.getUTCFullYear() > 1990 && d.getUTCFullYear() < 2100) val = d.toLocaleDateString("fr-FR", { timeZone: "UTC" });
        }
      }
      row[colIdx(ref)] = val.trim();
    }
    out.push(Array.from(row, (x) => x || ""));
  }
  return out.filter((r) => r.some((c) => c));
}

/** Type de solution : la valeur exacte du modèle, ou une valeur approchée */
export function toSolutionType(raw: string): string | undefined {
  const k = normKey(raw);
  if (!k) return undefined;
  const exact = SOLUTION_TYPES.find((t) => normKey(t) === k);
  if (exact) return exact;
  if (/excel|access/.test(k)) return "Fichier Excel ou Access";
  if (/plateforme publique|service de l etat|administration/.test(k)) return PUBLIC_TYPE;
  if (k === "site web" || k === "site" || k === "web") return "Site web";
  if (/as400/.test(k)) return "Application sur l'AS400";
  if (/^ia$|assistant/.test(k)) return "Assistant IA";
  return undefined;
}

const URL_RE = /^(https?:\/\/|\\\\)\S+$/i;
/** « www.site.es » devient « https://www.site.es » ; ce qui n'est pas une adresse reste du texte */
export function asUrl(s: string): string | undefined {
  const v = (s || "").trim();
  if (!v || /\s/.test(v)) return undefined;
  if (URL_RE.test(v)) return v;
  if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/\S*)?$/i.test(v)) return `https://${v}`;
  return undefined;
}

export type ImportRow = {
  name: string;
  editor?: string;
  type?: string;
  purpose?: string;
  link?: string;
  testLink?: string;
  otherLinks: string[];
  usedBy?: string;
  used?: string;
  reporters: string[];
  /** Nombre de lignes du fichier regroupées sous ce nom */
  merged: number;
};

/** Lignes brutes → outils : l'en-tête donne le sens des colonnes ; un même nom regroupe ses lignes */
export function toImportRows(raw: string[][]): { rows: ImportRow[]; header: boolean; mergedLines: number } {
  const map = raw.length ? headerMap(raw[0]) : null;
  const body = map ? raw.slice(1) : raw;
  const at = (r: string[], c: Col, fallback?: number) => {
    const i = map ? map[c] : fallback;
    return i === undefined ? "" : (r[i] || "").trim();
  };
  const by = new Map<string, ImportRow>();
  let mergedLines = 0;
  for (const r of body) {
    const name = at(r, "name", 0);
    if (!name || name.length > 200 || /^outil$/i.test(name)) continue;
    const key = normKey(name);
    if (!key) continue;
    const rawLink = at(r, "link");
    const link = asUrl(rawLink);
    const others = at(r, "otherLinks")
      .split(/[\s,;]+/)
      .map(asUrl)
      .filter(Boolean) as string[];
    let purpose = at(r, "purpose");
    // Une « adresse » qui n'en est pas une (« accès par FTP ») est gardée dans la description
    if (rawLink && !link) purpose = [purpose, `Accès : ${rawLink}`].filter(Boolean).join("\n");
    const reporter = [at(r, "reporter"), at(r, "date")].filter(Boolean).join(", le ").replace(/^, le /, "");
    const cur = by.get(key);
    if (!cur) {
      by.set(key, {
        name,
        editor: at(r, "editor", 1) || undefined,
        type: toSolutionType(at(r, "type")),
        purpose: purpose || undefined,
        link,
        testLink: asUrl(at(r, "testLink")),
        otherLinks: others,
        usedBy: at(r, "usedBy") || undefined,
        used: at(r, "used", 2) || undefined,
        reporters: reporter ? [reporter] : [],
        merged: 1,
      });
    } else {
      mergedLines++;
      cur.merged++;
      cur.editor ||= at(r, "editor", 1) || undefined;
      const t = toSolutionType(at(r, "type"));
      if (t && (!cur.type || cur.type === "Je ne sais pas")) cur.type = t;
      if (purpose && !(cur.purpose || "").includes(purpose)) cur.purpose = [cur.purpose, purpose].filter(Boolean).join("\n");
      for (const u of [link, ...others]) if (u && u !== cur.link && !cur.otherLinks.includes(u)) cur.link ? cur.otherLinks.push(u) : (cur.link = u);
      cur.testLink ||= asUrl(at(r, "testLink"));
      cur.usedBy ||= at(r, "usedBy") || undefined;
      cur.used ||= at(r, "used", 2) || undefined;
      if (reporter && !cur.reporters.includes(reporter)) cur.reporters.push(reporter);
    }
  }
  return { rows: [...by.values()].slice(0, 500), header: !!map, mergedLines };
}

/** Le texte « À quoi elle sert » d'une fiche : la description, les autres pages, qui l'a signalé */
export function purposeText(r: ImportRow): string | undefined {
  const parts = [r.purpose, r.otherLinks.length ? `Autres pages : ${r.otherLinks.join(" ; ")}` : "", r.reporters.length ? `Signalé par : ${r.reporters.join(" ; ")}` : ""].filter(Boolean);
  return parts.length ? parts.join("\n") : undefined;
}
