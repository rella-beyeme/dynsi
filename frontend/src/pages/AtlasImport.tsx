import { useMemo, useState } from "react";
import { useStore, uid } from "../model/store";
import type { Diagram, DiagramRevision } from "../model/types";
import { importDrawio } from "../model/infraPlan";
import { adoptAtlasIds, matchSite, readAtlasPlan } from "../model/infraNet";
import type { Plan } from "../model/infraNet";
import { Btn, Icon, Modal } from "../ui/kit";
import { go } from "../ui/nav";
import { saveInfraPlan } from "./InfraEditor";

// =====================================================================
// Import des plans d'Atlas (maquette « Schémas : importer des plans
// Atlas ») : un schéma d'infrastructure privé par plan, site retrouvé par
// son nom. Les fiches d'équipement ne sont ni créées ni modifiées ici :
// elles le seront, comme pour tout plan, au premier « Enregistrer ».
// =====================================================================

type Row = { key: string; file: string; title: string; detail: string; hasIp: boolean; model: boolean; plan: Plan; site: string; siteGuess: string; error?: string };
export const ATLAS_TAG = "Importé d'Atlas";

const base = (f: string) => f.replace(/\.(json|drawio|xml)$/i, "");
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

export function AtlasImport({ onClose }: { onClose: () => void }) {
  const db = useStore((s) => s.db);
  const notify = useStore((s) => s.notify);
  const upsertDiagram = useStore((s) => s.upsertDiagram);
  const log = useStore((s) => s.log);
  const mine = useStore((s) => s.myDiagrams)().filter((d) => d.access === "owner" && d.kind === "infrastructure");
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const sites = useMemo(() => Object.values(db.entities).filter((e) => e.type === "site").sort((a, b) => a.name.localeCompare(b.name, "fr")), [db.entities]);

  const read = async (files: FileList | File[]) => {
    const list = [...files].slice(0, 40);
    // Un même plan exporté en .json et en .drawio : le .json (plus complet) est gardé
    const jsonNames = new Set(list.filter((f) => /\.json$/i.test(f.name)).map((f) => base(f.name)));
    const out: Row[] = [];
    for (const f of list) {
      if (/\.(drawio|xml)$/i.test(f.name) && jsonNames.has(base(f.name))) continue;
      if (f.size > 15 * 1024 * 1024) {
        out.push({ key: uid("r"), file: f.name, title: f.name, detail: "", hasIp: false, model: false, plan: { nodes: [], links: [], nets: [] }, site: "", siteGuess: "", error: "Fichier trop volumineux (plus de 15 Mo)" });
        continue;
      }
      try {
        const text = await f.text();
        if (/\.json$/i.test(f.name)) {
          const a = readAtlasPlan(f.name, text);
          const model = /type|mod[eè]le/i.test(a.site.name + " " + a.site.category) || /modele/i.test(f.name);
          const site = matchSite(db, a.site.name);
          const c = a.counts;
          out.push({
            key: uid("r"),
            file: f.name,
            title: a.site.name,
            detail: [a.site.category, a.levels.length > 1 ? plural(a.levels.length, "étage") : "", plural(a.plan.nodes.filter((n) => !["bloc", "internet", "bvpn", "siteLink"].includes(n.kind)).length, "équipement"), plural(c.links, "liaison"), c.nets ? plural(c.nets, "réseau") .replace("réseaus", "réseaux") : "", c.inventory ? `${c.inventory} fiche${c.inventory > 1 ? "s" : ""} d'inventaire` : "", a.hasIp ? "" : "aucune adresse"].filter(Boolean).join(" · "),
            hasIp: a.hasIp,
            model,
            plan: adoptAtlasIds(db, { ...a.plan, ...(a.levels.length ? { floors: a.levels } : {}) }),
            site,
            siteGuess: a.site.name,
          });
        } else {
          const r = importDrawio(text, db);
          const name = base(f.name).replace(/^atlas[-_ ]?/i, "").replace(/[-_]+/g, " ");
          const hasIp = r.graph.nodes.some((n) => n.ip) || r.graph.links.some((l) => l.ia || l.ib) || r.graph.nets.length > 0;
          out.push({ key: uid("r"), file: f.name, title: name, detail: [plural(r.pages, "page"), plural(r.graph.nodes.length, "élément"), plural(r.graph.links.length, "liaison"), hasIp ? "" : "aucune adresse"].filter(Boolean).join(" · "), hasIp, model: /modele|type/i.test(name), plan: adoptAtlasIds(db, r.graph as Plan), site: matchSite(db, name), siteGuess: name });
        }
      } catch (e: any) {
        out.push({ key: uid("r"), file: f.name, title: f.name, detail: "", hasIp: false, model: false, plan: { nodes: [], links: [], nets: [] }, site: "", siteGuess: "", error: e.message });
      }
    }
    setRows((r) => [...r, ...out]);
  };
  const existing = (site: string) => mine.find((d) => d.site === site && (d.infraView || "logique") === "logique" && ((d.description || "").startsWith(ATLAS_TAG) || /^Reprise Atlas/.test(d.description || "")));
  const ok = rows.filter((r) => !r.error && r.site);
  const withIp = rows.filter((r) => !r.error && r.hasIp).length;

  const run = async () => {
    setBusy(true);
    const now = new Date();
    const stamp = now.toLocaleDateString("fr-FR");
    let created = 0, replaced = 0, nodes = 0, links = 0, nets = 0;
    let first = "";
    for (const r of ok) {
      const siteName = db.entities[r.site]?.name || r.title;
      const description = `${ATLAS_TAG} (${r.file}) le ${stamp}`;
      const old = existing(r.site);
      if (old) {
        // Remplacer le plan : l'ancien est gardé dans une version
        const res = await saveInfraPlan(old, r.plan, { createFiches: false });
        if (!res.ok) {
          notify(`${siteName} : ${res.error}`, "warn");
          continue;
        }
        const cur = useStore.getState().db.diagrams.find((d) => d.id === old.id)!;
        const prev = cur.revisions[cur.revisions.length - 1];
        const rev: DiagramRevision = { n: (prev?.n || 0) + 1, at: now.toISOString(), by: db.currentUser, comment: `Plan remplacé par l'import d'Atlas (${r.file})`, status: "Brouillon", elements: [{ type: "infra-graph", graph: old.graph }], linkedIds: [], sourceRevision: prev?.n };
        upsertDiagram({ ...cur, description, revisions: [...cur.revisions, rev] } as Diagram);
        replaced++;
        first ||= old.id;
      } else {
        const id = uid("dgm");
        upsertDiagram({ id, name: r.model ? `Plan type : ${r.title.replace(/\s*type$/i, "").toLowerCase()}` : `Plan logique : ${siteName}`, description, kind: "infrastructure", infraView: "logique", site: r.site, graph: r.plan, elements: [], updatedAt: now.toISOString(), updatedBy: db.currentUser, revisions: [] } as Diagram);
        created++;
        first ||= id;
      }
      nodes += r.plan.nodes.length;
      links += r.plan.links.length;
      nets += r.plan.nets.length;
    }
    setBusy(false);
    if (!created && !replaced) return;
    log({ action: "import", target: "Plans Atlas", targetType: "schéma", detail: `${created} schéma(s) créé(s), ${replaced} remplacé(s) : ${nodes} éléments, ${links} liaisons, ${nets} réseaux` });
    notify(`${created ? plural(created, "schéma") + " créé" + (created > 1 ? "s" : "") : ""}${created && replaced ? ", " : ""}${replaced ? replaced + " remplacé" + (replaced > 1 ? "s" : "") : ""} : ${plural(nodes, "élément")}, ${plural(links, "liaison")}, ${nets} réseau${nets > 1 ? "x" : ""}`);
    onClose();
    if (first) go("studio", { id: first });
  };

  return (
    <Modal title="Importer des plans Atlas" onClose={onClose} wide>
      <div className="stack">
        <p className="muted small">Déposez un ou plusieurs fichiers exportés d'Atlas (.json, ou .drawio). Un schéma d'infrastructure est créé pour chaque plan.</p>
        <label
          className={`ai-drop ${over ? "over" : ""}`}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => (e.preventDefault(), setOver(false), read(e.dataTransfer.files))}
        >
          <Icon name="Upload" size={18} />
          <span>
            Glissez les fichiers ici ou <u>choisissez-les</u>
          </span>
          <input type="file" multiple accept=".json,.drawio,.xml" aria-label="Fichiers Atlas" onChange={(e) => e.target.files && (read(e.target.files), (e.target.value = ""))} hidden />
        </label>
        {rows.length > 0 && (
          <div className="ai-list">
            <div className="ai-h">
              <span>{plural(rows.filter((r) => !r.error).length, "plan")} trouvé{rows.filter((r) => !r.error).length > 1 ? "s" : ""}</span>
              <span>Site du référentiel</span>
              <span>Action</span>
            </div>
            {rows.map((r) => (
              <div key={r.key} className={`ai-row ${r.error ? "err" : ""}`}>
                <div className="ai-plan">
                  <b>
                    {r.title}
                    {r.hasIp && <span className="ai-ip">adresses IP</span>}
                  </b>
                  <span className="muted small">{r.error || r.detail}</span>
                  <span className="muted small mono">{r.file}</span>
                </div>
                {r.error ? (
                  <span />
                ) : (
                  <div>
                    <select className="ip-in" value={r.site} aria-label={`Site de ${r.title}`} onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, site: e.target.value } : x)))}>
                      <option value="">Choisir un site…</option>
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {!r.site && <div className="ai-miss">Aucun site de ce nom : choisissez-le ou créez la fiche du site</div>}
                  </div>
                )}
                <div className="ai-act">
                  {r.error ? <span className="muted small">Ignoré</span> : r.site && existing(r.site) ? <span className="ai-repl">Remplacer le plan</span> : <span>Nouveau schéma</span>}
                  <button className="icon-btn sm" title="Retirer de la liste" aria-label={`Retirer ${r.file}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    <Icon name="X" size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {withIp > 0 && (
          <div className="callout warn">
            <Icon name="ShieldAlert" />
            <div>
              {withIp > 1 ? `${withIp} plans contiennent` : "Un plan contient"} de vraies adresses IP et des noms d'équipements. Les schémas créés sont <b>privés</b> : vous seul les voyez. Vous pourrez les partager, uniquement avec des personnes qui ont accès à l'Infrastructure.
            </div>
          </div>
        )}
        {rows.length > 0 && (
          <p className="muted small">
            Vue des schémas créés : <b>logique</b> (réseaux, flux, VLAN). Les fiches d'équipement du référentiel ne sont ni créées ni modifiées : elles le seront au premier « Enregistrer » du plan.
          </p>
        )}
        <div className="row gap-s" style={{ justifyContent: "flex-end" }}>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Check" disabled={!ok.length || busy} onClick={run}>
            {ok.length ? `Créer ${plural(ok.length, "schéma")}`.replace(/Créer (\d+) schémas?/, (m, n) => (ok.every((r) => existing(r.site)) ? `Remplacer ${plural(+n, "plan")}` : m)) : "Créer"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
}
