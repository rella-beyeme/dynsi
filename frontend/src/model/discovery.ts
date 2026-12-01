import type { DB, DiscoveryItem, Entity } from "./types";

// =====================================================================
// Découverte & rapprochement
// En cible, chaque source est un connecteur côté serveur (tâche planifiée)
// qui pousse des « éléments découverts » ; l'humain qualifie.
// Ici les collectes sont simulées pour la démonstration.
// =====================================================================

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\.(corp|dmz|dc\d)\.local|\.local/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function trigrams(s: string) {
  const t = new Set<string>();
  const x = `  ${norm(s)} `;
  for (let i = 0; i < x.length - 2; i++) t.add(x.slice(i, i + 3));
  return t;
}

export function similarity(a: string, b: string) {
  const A = trigrams(a), B = trigrams(b);
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return (2 * inter) / (A.size + B.size || 1);
}

/** Propose les objets du référentiel les plus proches d'un élément découvert. */
export function suggestMatches(db: DB, it: DiscoveryItem, n = 3): { e: Entity; score: number }[] {
  const types = it.kind === "logiciel" ? ["application"] : it.kind === "flux" || it.kind === "traitement-etl" ? ["flow"] : ["infra", "application"];
  const cands = Object.values(db.entities).filter((e) => types.includes(e.type));
  const scored = cands.map((e) => {
    const keys = [e.name, e.code || "", e.f.hostname || "", e.f.technology || "", e.f.ip || ""].filter(Boolean);
    let s = Math.max(...keys.map((k) => similarity(it.label, k)), it.hostname ? Math.max(...keys.map((k) => similarity(it.hostname!, k))) : 0);
    if (it.ip && e.f.ip && it.ip === e.f.ip) s = 1;
    if (it.hostname && e.f.hostname && norm(it.hostname) === norm(e.f.hostname)) s = 1;
    if (e.type === "flow" && it.sourceHost && it.targetHost) {
      const src = db.entities[e.f.source], tgt = db.entities[e.f.target];
      const hs = (x?: Entity) => (x ? [x.f.hostname || "", x.name] : []);
      const m1 = Math.max(0, ...hs(src).map((k) => similarity(it.sourceHost!, k)));
      const m2 = Math.max(0, ...hs(tgt).map((k) => similarity(it.targetHost!, k)));
      s = Math.max(s, (m1 + m2) / 2);
    }
    return { e, score: s };
  });
  return scored.filter((x) => x.score >= 0.45).sort((a, b) => b.score - a.score).slice(0, n);
}

/** Retrouve un hôte (infra) par nom d'hôte / IP pour créer un flux découvert. */
export function findHost(db: DB, host?: string): Entity | undefined {
  if (!host) return undefined;
  const h = norm(host);
  return Object.values(db.entities).find((e) => (e.type === "infra" || e.type === "application") && (norm(e.f.hostname || "") === h || norm(e.name) === h || norm(e.name).startsWith(h.split(" ")[0] + " ")));
}

const POOL: Record<string, Omit<DiscoveryItem, "id" | "status" | "firstSeen" | "lastSeen">[]> = {
  "src-vcenter": [
    { sourceId: "src-vcenter", kind: "vm", label: "srv-poc-ia01", hostname: "srv-poc-ia01.corp.local", ip: "10.10.9.55", detail: "VM GPU créée il y a 3 semaines, propriétaire inconnu, ports 8000/8080 ouverts", lastActivity: "2026-11-19", signal: "orpheline" },
    { sourceId: "src-vcenter", kind: "vm", label: "srv-ftp-partenaires", hostname: "srv-ftp-partenaires.dmz.local", ip: "172.16.1.40", detail: "Serveur FTP en DMZ, dernière connexion entrante il y a 210 jours", lastActivity: "2026-04-24", signal: "orpheline" },
  ],
  "src-edr": [
    { sourceId: "src-edr", kind: "logiciel", label: "Mistral Le Chat (bureau)", installs: 6, detail: "Installé hors catalogue", signal: "shadow-it" },
    { sourceId: "src-edr", kind: "logiciel", label: "Power BI Desktop", installs: 48, detail: "Client de l'application Power BI" },
    { sourceId: "src-edr", kind: "logiciel", label: "WinSCP", installs: 22, detail: "Client SFTP — à rapprocher des flux batch", signal: "inconnu" },
  ],
  "src-ndr": [
    { sourceId: "src-ndr", kind: "flux", label: "srv-talend01 → srv-dwh01:1433", sourceHost: "srv-talend01.corp.local", targetHost: "srv-dwh01.corp.local", port: 1433, detail: "Connexion SQL nocturne (02:00-02:40)" },
    { sourceId: "src-ndr", kind: "flux", label: "srv-poc-ia01 → api.openai.com:443", sourceHost: "srv-poc-ia01.corp.local", targetHost: "api.openai.com", port: 443, detail: "Volume sortant important (1,2 Go / jour)", signal: "shadow-it" },
  ],
  "src-etl": [
    { sourceId: "src-etl", kind: "traitement-etl", label: "Job Talend « IMP_PRIX_CONCURRENTS »", detail: "Lit un fichier SFTP externe → écrit la base Pricing, quotidien 05:30", sourceHost: "sftp externe", targetHost: "srv-pricing01.corp.local" },
  ],
  "src-snmp": [
    { sourceId: "src-snmp", kind: "équipement", label: "Caméra IP dépôt A #3", ip: "10.30.1.33", detail: "Mot de passe par défaut probable (fabricant connu)", signal: "obsolète" },
    { sourceId: "src-snmp", kind: "équipement", label: "Imprimante siège 2e étage", ip: "10.20.2.50", detail: "SNMP v1 public", signal: "inconnu" },
  ],
};

export function simulateCollect(db: DB, sourceId: string): DiscoveryItem[] {
  const pool = POOL[sourceId] || [];
  const ts = new Date().toISOString();
  return pool
    .filter((p) => !db.discovery.some((d) => d.label === p.label))
    .map((p, i) => ({ ...p, id: `dsc-${Date.now().toString(36)}-${i}`, status: "À qualifier" as const, firstSeen: ts, lastSeen: ts }));
}

/** Parse CSV (séparateur ; ou ,) en lignes d'objets. */
export function parseCSV(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (!lines.length) return { headers: [], rows: [] };
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ";" : ",";
  const split = (l: string) => {
    const out: string[] = [];
    let cur = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') {
        if (q && l[i + 1] === '"') (cur += '"'), i++;
        else q = !q;
      } else if (c === sep && !q) (out.push(cur), (cur = ""));
      else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const headers = split(lines[0]);
  const rows = lines.slice(1).map((l) => {
    const v = split(l);
    return Object.fromEntries(headers.map((h, i) => [h, v[i] ?? ""]));
  });
  return { headers, rows };
}
