import { useEffect, useMemo, useState } from "react";
import { DEMO, api } from "../../api";
import { useStore, uid } from "../../model/store";
import type { Diagram } from "../../model/types";
import { INFRA_KINDS, SITE_KINDS, catLabel, payload, prepare, readAtlasExport, sampleBook, siteTarget, summary } from "../../model/atlasReprise";
import type { Group, Payload, Prepared, SiteRow } from "../../model/atlasReprise";
import { Btn, Empty, Icon } from "../../ui/kit";
import { go } from "../../ui/nav";

// =====================================================================
// Paramètres › Reprise d'Atlas (point 70, maquette validée le 17 décembre)
// Aperçu (sites, équipements, plan IP), puis « Appliquer la reprise ».
// Sur le serveur : une copie des fiches et des schémas est faite juste
// avant, et la reprise peut être retirée en bloc.
// La version de test n'accepte que des données d'exemple.
// =====================================================================

type Tab = "sites" | "equipements" | "ip";
type Done = { id?: number | string; at: string; by?: string; source?: string; label?: string; summary?: any; removed_at?: string | null; removed?: any; created?: number };
const DEMO_KEY = "dynmapsi.demo.reprises";
const fr = (n: number) => n.toLocaleString("fr-FR");
const when = (s?: string) => (s ? new Date(s).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "");

function demoList(): (Done & { ids: string[]; stamps: Record<string, string> })[] {
  try {
    return JSON.parse(localStorage.getItem(DEMO_KEY) || "[]");
  } catch {
    return [];
  }
}
function demoSave(l: ReturnType<typeof demoList>) {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify(l));
  } catch {
    /* version de test : historique de la session seulement */
  }
}

/** Version de test : la même reprise, appliquée aux données de démonstration */
function applyLocal(p: Payload): Done & { ids: string[]; stamps: Record<string, string> } {
  const st = useStore.getState();
  const ids: string[] = [];
  const out = { sitesCreated: 0, devicesCreated: 0, completed: 0, netsAdded: 0, plans: 0, skipped: 0 };
  for (const s of p.sites)
    if (!st.db.entities[s.id]) {
      st.upsertEntity({ id: s.id, type: "site", name: s.name, source: "import", f: { kind: s.kind, country: s.country, tags: [p.label], atlasId: s.atlasId } }, { silent: true });
      ids.push(s.id);
      out.sitesCreated++;
    }
  for (const d of p.devices)
    if (!useStore.getState().db.entities[d.id]) {
      st.upsertEntity({ id: d.id, type: "infra", name: d.name, source: "import", f: { kind: d.kind, status: "Actif", ...(d.ip ? { ip: d.ip } : {}), site: d.site, ...(d.aliases.length ? { otherNames: d.aliases.join(", ") } : {}), tags: [p.label], atlasId: d.atlasId } }, { silent: true });
      ids.push(d.id);
      out.devicesCreated++;
    }
  for (const c of p.complete) {
    const e = useStore.getState().db.entities[c.id];
    if (!e) continue;
    const add: Record<string, string> = {};
    if (!e.f.site && c.site) add.site = c.site;
    if (!e.f.ip && c.ip) add.ip = c.ip;
    if (Object.keys(add).length) (st.upsertEntity({ ...e, f: { ...e.f, ...add } }, { silent: true }), out.completed++);
  }
  for (const n of p.nets) {
    const me = st.db.currentUser;
    const d = useStore.getState().db.diagrams.find((x) => x.kind === "infrastructure" && x.site === n.site && (x.infraView || "logique") === "logique" && (x as any).access === "owner");
    const list = n.nets.map((x) => ({ id: uid("net"), ...x }));
    if (d) {
      const g = d.graph || { nodes: [], links: [], nets: [] };
      const have = new Set(g.nets.map((x) => x.cidr));
      const fresh = list.filter((x) => !have.has(x.cidr));
      if (!fresh.length) continue;
      st.setDiagramGraph(d.id, { ...g, nets: [...g.nets, ...fresh] }, (d.generation || 0) + 1, new Date().toISOString());
      out.netsAdded += fresh.length;
    } else {
      st.upsertDiagram({ id: uid("dgm"), name: `Plan logique : ${st.db.entities[n.site]?.name || "site"}`, description: `${p.label} : plan IP`, kind: "infrastructure", infraView: "logique", site: n.site, graph: { nodes: [], links: [], nets: list }, elements: [], updatedAt: new Date().toISOString(), updatedBy: me, revisions: [] } as Diagram);
      out.netsAdded += list.length;
    }
    out.plans++;
  }
  const now = new Date().toISOString();
  const db = useStore.getState().db;
  st.log({ action: "import", target: "Reprise d'Atlas", targetType: "fiche", detail: `Reprise d'Atlas (${p.source}) : ${out.sitesCreated} sites créés, ${out.devicesCreated} fiches créées, ${out.completed} complétées, ${out.netsAdded} réseaux` });
  return { id: Date.now(), at: now, by: db.currentUser, source: p.source, label: p.label, summary: out, created: ids.length, ids, stamps: Object.fromEntries(ids.map((id) => [id, db.entities[id]?.updatedAt || now])) };
}

export function AtlasReprise() {
  const db = useStore((s) => s.db);
  const notify = useStore((s) => s.notify);
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [sample, setSample] = useState(false);
  const [tab, setTab] = useState<Tab>("sites");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Done[]>([]);
  const [result, setResult] = useState<Done | null>(null);
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);

  const loadHistory = async () => {
    if (DEMO) return setHistory(demoList());
    try {
      setHistory(await api.get("/api/admin/atlas-reprises"));
    } catch {
      setHistory([]);
    }
  };
  useEffect(() => {
    loadHistory();
  }, []);

  const read = async (f?: File) => {
    if (!f) return;
    setErr("");
    setResult(null);
    try {
      const { book, source } = await readAtlasExport(f);
      setPrep(prepare(useStore.getState().db, book, f.name, source));
      setSample(false);
      setTab("sites");
    } catch (e: any) {
      setPrep(null);
      setErr(e.message);
    }
  };
  const loadSample = () => {
    setErr("");
    setResult(null);
    setPrep(prepare(useStore.getState().db, sampleBook(), "exemple-atlas.zip", new Date().toISOString().slice(0, 10)));
    setSample(true);
    setTab("sites");
  };
  const sum = prep ? summary(prep) : null;
  const pl = useMemo(() => (prep && sum ? payload(prep) : null), [prep, sum?.match, sum?.create, sum?.skip, sum?.choose, sum?.retained, sum?.fresh]);
  const netsNew = useMemo(() => {
    if (!pl) return 0;
    const st = useStore.getState().db;
    return pl.nets.reduce((n, x) => {
      const d = st.diagrams.find((g) => g.kind === "infrastructure" && g.site === x.site && (g.infraView || "logique") === "logique" && (g as any).access === "owner");
      const have = new Set((d?.graph?.nets || []).map((y) => y.cidr));
      return n + x.nets.filter((y) => !have.has(y.cidr)).length;
    }, 0);
  }, [pl]);
  const nothing = !!pl && !pl.sites.length && !pl.devices.length && !pl.complete.length && !netsNew;

  const apply = async () => {
    if (!prep || !sum) return;
    if (sum.choose) return notify(`${sum.choose} site(s) à choisir avant d'appliquer`, "warn");
    const p = payload(prep);
    if (!window.confirm(`Appliquer la reprise ?\n\n${p.sites.length} site(s) créé(s), ${p.devices.length} fiche(s) d'équipement créée(s), ${p.complete.length} complétée(s), ${p.nets.reduce((n, x) => n + x.nets.length, 0)} réseau(x).\n\nUne copie des fiches et des schémas est faite juste avant.`)) return;
    setBusy(true);
    try {
      if (DEMO) {
        const done = applyLocal(p);
        demoSave([done, ...demoList()].slice(0, 20));
        setResult(done);
      } else {
        const r: any = await api.post("/api/admin/atlas-reprise", p);
        await useStore.getState().bootstrap();
        setResult({ id: r.id, at: r.at, by: db.currentUser, source: p.source, label: p.label, summary: r });
      }
      setPrep(null);
      loadHistory();
    } catch (e: any) {
      notify(e.message || "Reprise impossible", "warn");
    } finally {
      setBusy(false);
    }
  };

  const retire = async (h: Done) => {
    if (!window.confirm(`Retirer la reprise du ${when(h.at)} ?\n\nLes sites et les fiches qu'elle a créés et que personne n'a modifiés depuis sont supprimés. Les fiches complétées gardent leurs ajouts.`)) return;
    try {
      let r: { deleted: number; kept: number };
      if (DEMO) {
        const list = demoList();
        const one = list.find((x) => x.id === h.id);
        const st = useStore.getState();
        let deleted = 0, kept = 0;
        for (const id of one?.ids || []) {
          const e = st.db.entities[id];
          if (!e) continue;
          if (e.updatedAt === one!.stamps[id]) (st.deleteEntity(id), deleted++);
          else kept++;
        }
        r = { deleted, kept };
        demoSave(list.map((x) => (x.id === h.id ? { ...x, removed_at: new Date().toISOString(), removed: r } : x)));
      } else {
        r = await api.post(`/api/admin/atlas-reprises/${h.id}/retirer`, {});
        await useStore.getState().bootstrap();
      }
      notify(`Reprise retirée : ${r.deleted} fiche(s) supprimée(s)${r.kept ? `, ${r.kept} gardée(s) car modifiée(s) depuis` : ""}`);
      setResult(null);
      loadHistory();
    } catch (e: any) {
      notify(e.message || "Retrait impossible", "warn");
    }
  };

  return (
    <div className="stack ar">
      <div>
        <h2>Reprise d'Atlas</h2>
        <p className="muted">Les sites, les équipements réseau et les serveurs, et le plan IP, repris de l'export d'Atlas. Rien n'est écrit avant « Appliquer la reprise ».</p>
      </div>

      {result ? (
        <ResultCard r={result} onRetire={() => retire(result)} onNew={() => setResult(null)} />
      ) : !prep ? (
        <>
          {DEMO ? (
            <div className="callout">
              <Icon name="ShieldAlert" />
              <div>
                La version de test n'accepte pas l'export réel d'Atlas : il contient de vraies adresses IP et des noms d'équipements, et ne va que sur le serveur DynMapSI. Vous pouvez essayer la reprise avec des <b>données d'exemple</b> inventées.
                <div style={{ marginTop: 8 }}>
                  <Btn small kind="primary" icon="Play" onClick={loadSample}>
                    Essayer avec des données d'exemple
                  </Btn>
                </div>
              </div>
            </div>
          ) : (
            <label className="ai-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), read(e.dataTransfer.files[0]))}>
              <Icon name="Upload" size={18} />
              <span>
                Déposez l'export d'Atlas (archive .zip, ou son fichier <code>rpfr.js</code>) ou <u>choisissez-le</u>
              </span>
              <input type="file" accept=".zip,.js" hidden aria-label="Export d'Atlas" onChange={(e) => (read(e.target.files?.[0]), (e.target.value = ""))} />
            </label>
          )}
          {err && (
            <div className="callout warn">
              <Icon name="TriangleAlert" />
              <div>{err}</div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="ar-file">
            <span className="ar-ok">✓</span>
            <div className="grow">
              <b>{prep.file}</b>
              <div className="muted small">
                {sample ? "Données d'exemple, inventées" : `Export d'Atlas du ${prep.source.split("-").reverse().join("/")}`} · {fr(prep.total)} équipements, {fr(prep.sites.length)} sites · lu dans votre navigateur
              </div>
            </div>
            <button className="link-plain" onClick={() => (setPrep(null), setSample(false))}>
              Changer de fichier
            </button>
          </div>
          {!sample && (
            <div className="ar-real">
              <Icon name="TriangleAlert" size={15} />
              Cette archive contient de vraies adresses IP et des noms d'équipements. Elle n'est envoyée qu'au serveur DynMapSI, et les fiches créées ne sont visibles que des personnes qui ont accès à l'Infrastructure.
            </div>
          )}
          <div className="ar-cards">
            {(
              [
                ["sites", "1. Sites", fr(sum!.sites), `${fr(sum!.match)} rapprochés · ${fr(sum!.create)} à créer · ${fr(sum!.choose)} à choisir${sum!.skip ? ` · ${fr(sum!.skip)} non repris` : ""}`],
                ["equipements", "2. Équipements", fr(sum!.retained), `retenus sur ${fr(prep.total)} · ${fr(sum!.fresh)} nouvelles fiches · ${fr(sum!.complete)} déjà au référentiel${sum!.already ? ` · ${fr(sum!.already)} déjà repris` : ""}`],
                ["ip", "3. Plan IP", `${fr(sum!.nets)} réseaux`, `dans l'Adressage de ${fr(sum!.netSites)} site(s)`],
              ] as [Tab, string, string, string][]
            ).map(([k, t, n, s]) => (
              <button key={k} className={`ar-card ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
                <span>{t}</span>
                <b>{n}</b>
                <small>{s}</small>
              </button>
            ))}
          </div>
          <div className="card ar-panel">
            <div className="ip-tabs ar-tabs" role="tablist">
              {(
                [
                  ["sites", "Sites", sum!.sites],
                  ["equipements", "Équipements", sum!.retained],
                  ["ip", "Plan IP", sum!.nets],
                ] as [Tab, string, number][]
              ).map(([k, t, n]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                  {t} <span className="cnt">{fr(n)}</span>
                </button>
              ))}
            </div>
            {tab === "sites" && <SitesTab prep={prep} onChange={refresh} />}
            {tab === "equipements" && <DevicesTab prep={prep} sum={sum!} onChange={refresh} />}
            {tab === "ip" && <IpTab prep={prep} />}
          </div>
          <div className="ar-foot">
            <div className="grow small muted">
              {DEMO ? "Version de test : la reprise s'applique aux données de démonstration de ce navigateur." : "Une copie des fiches, des liens et des schémas d'infrastructure est faite juste avant. Tout passe au journal d'audit, et les fiches créées portent l'étiquette"} {!DEMO && <b>« {prep.label} »</b>}
              {!DEMO && " pour les retrouver ou les retirer en bloc."}
              {nothing && <div className="ar-block">Rien de nouveau dans cet export : tout a déjà été repris.</div>}
              {sum!.choose > 0 && <div className="ar-block">{sum!.choose} site(s) à choisir avant d'appliquer (un site, « Créer » ou « Ne pas reprendre »).</div>}
            </div>
            <Btn onClick={() => (setPrep(null), setSample(false))}>Annuler</Btn>
            <Btn kind="primary" icon="Check" disabled={busy || sum!.choose > 0 || nothing} onClick={apply}>
              Appliquer la reprise
            </Btn>
          </div>
        </>
      )}

      {history.length > 0 && (
        <div className="card ar-panel">
          <div className="ar-h">Les reprises</div>
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                <th>Export d'Atlas</th>
                <th>Résultat</th>
                <th>Par</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={String(h.id)}>
                  <td>{when(h.at)}</td>
                  <td>{h.source ? h.source.split("-").reverse().join("/") : "—"}</td>
                  <td className="small">
                    {resultText(h.summary)}
                    {h.removed_at && (
                      <div className="muted">
                        Retirée le {when(h.removed_at)} : {h.removed?.deleted ?? 0} fiche(s) supprimée(s){h.removed?.kept ? `, ${h.removed.kept} gardée(s)` : ""}
                      </div>
                    )}
                  </td>
                  <td>{h.by}</td>
                  <td style={{ textAlign: "right" }}>
                    {!h.removed_at && (
                      <button className="ip-del" style={{ marginTop: 0 }} onClick={() => retire(h)}>
                        Retirer…
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const resultText = (s: any) => (s ? `${fr(s.sitesCreated || 0)} sites créés, ${fr(s.devicesCreated || 0)} fiches créées, ${fr(s.completed || 0)} complétées, ${fr(s.netsAdded || 0)} réseaux` : "—");

function ResultCard({ r, onRetire, onNew }: { r: Done; onRetire: () => void; onNew: () => void }) {
  const s = r.summary || {};
  return (
    <div className="ar-done">
      <div className="row gap-s" style={{ alignItems: "center" }}>
        <span className="ar-ok big">✓</span>
        <div>
          <b style={{ fontSize: 15 }}>Reprise appliquée le {when(r.at)}</b>
          <div className="muted small">
            Par {r.by} · export d'Atlas du {(r.source || "").split("-").reverse().join("/")}
            {!DEMO && " · copie faite juste avant"}
          </div>
        </div>
      </div>
      <div className="ar-kpis">
        {[
          [s.sitesCreated, "sites créés"],
          [s.devicesCreated, "fiches d'équipement créées"],
          [s.completed, "fiches complétées"],
          [s.netsAdded, "réseaux ajoutés"],
        ].map(([n, t]) => (
          <div key={t as string}>
            <b>{fr(n || 0)}</b>
            <span>{t}</span>
          </div>
        ))}
      </div>
      {s.plans > 0 && <p className="small">Plan IP : {fr(s.netsAdded || 0)} réseau(x) ajouté(s) à l'Adressage de {s.plans} schéma(s) « Plan logique », créés s'ils n'existaient pas, privés à votre nom.</p>}
      {s.skipped > 0 && <p className="small muted">{s.skipped} élément(s) ignoré(s) (données incomplètes).</p>}
      <div className="row gap-s">
        <Btn kind="primary" icon="List" onClick={() => go("referentiel", { type: "infra", etiquette: r.label || "" })}>
          Voir les fiches reprises
        </Btn>
        <Btn icon="History" onClick={() => go("journal")}>
          Voir le journal d'audit
        </Btn>
        <Btn icon="Upload" onClick={onNew}>
          Nouvelle reprise
        </Btn>
        <span className="grow" />
        <button className="ip-del" style={{ marginTop: 0 }} onClick={onRetire}>
          Retirer la reprise…
        </button>
      </div>
      <div className="ar-tip">Une nouvelle reprise (export d'Atlas plus récent) ne crée pas de doublon : les sites et les fiches déjà repris sont reconnus, seuls les nouveaux s'ajoutent, et rien de ce qui a été modifié dans DynMapSI n'est écrasé.</div>
    </div>
  );
}

function SitesTab({ prep, onChange }: { prep: Prepared; onChange: () => void }) {
  const db = useStore((s) => s.db);
  const [q, setQ] = useState("");
  const [f, setF] = useState<"" | SiteRow["action"]>("");
  const [limit, setLimit] = useState(60);
  const sites = useMemo(() => Object.values(db.entities).filter((e) => e.type === "site").sort((a, b) => a.name.localeCompare(b.name, "fr")), [db.entities]);
  const n = q.trim().toLowerCase();
  const rows = prep.sites.filter((r) => (!f || r.action === f) && (!n || r.name.toLowerCase().includes(n) || catLabel(r.category).toLowerCase().includes(n)));
  const count = (a: SiteRow["action"]) => prep.sites.filter((r) => r.action === a).length;
  const set = (r: SiteRow, v: string) => {
    if (v === "skip") r.action = "skip";
    else if (v.startsWith("c:")) (r.action = "create"), (r.kind = v.slice(2));
    else if (v.startsWith("m:")) (r.action = "match"), (r.target = v.slice(2)), (r.close = false);
    onChange();
  };
  const value = (r: SiteRow) => (r.action === "match" ? `m:${r.target}` : r.action === "create" ? `c:${r.kind}` : r.action === "skip" ? "skip" : "");
  return (
    <>
      <div className="ip-table-h">
        <input className="ip-in" placeholder="Filtrer les sites…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} />
        {(
          [
            ["", "Tous", prep.sites.length],
            ["match", "Rapprochés", count("match")],
            ["create", "À créer", count("create")],
            ["choose", "À choisir", count("choose")],
            ["skip", "Non repris", count("skip")],
          ] as [typeof f, string, number][]
        )
          .filter(([k, , c]) => !k || c > 0 || k === "choose")
          .map(([k, t, c]) => (
            <button key={k} className={`ip-chip ${f === k ? "on" : ""} ${k === "choose" && c ? "warn" : ""}`} onClick={() => setF(k)}>
              {t} {fr(c)}
            </button>
          ))}
      </div>
      <table className="tbl ar-sites">
        <thead>
          <tr>
            <th>Site dans Atlas</th>
            <th>Catégorie</th>
            <th>Site du référentiel</th>
            <th>Équipements</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((r) => (
            <tr key={r.key}>
              <td>
                <b>{r.name}</b>
              </td>
              <td className="muted">{catLabel(r.category)}</td>
              <td>
                <select className={`ip-in ar-sel ${r.action}`} value={value(r)} aria-label={`Site du référentiel pour ${r.name}`} onChange={(e) => set(r, e.target.value)}>
                  {r.action === "choose" && <option value="">Choisir un site…</option>}
                  {SITE_KINDS.map((k) => (
                    <option key={k} value={`c:${k}`}>
                      + Créer : {k}
                      {r.country === "Espagne" ? " (Espagne)" : ""}
                    </option>
                  ))}
                  <option value="skip">Ne pas reprendre</option>
                  <optgroup label="Sites du référentiel">
                    {sites.map((s) => (
                      <option key={s.id} value={`m:${s.id}`}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </td>
              <td>{fr(r.devices)}</td>
              <td className={`ar-act ${r.action}`}>{r.action === "match" ? (r.already ? "Déjà repris" : r.close ? "Rapproché (nom proche)" : "Rapproché") : r.action === "create" ? "À créer" : r.action === "skip" ? "Non repris" : "À choisir"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && (
        <div className="ip-table-h">
          <span className="muted small">… {fr(rows.length - limit)} autres sites</span>
          <Btn small onClick={() => setLimit(limit + 200)}>
            Afficher plus
          </Btn>
        </div>
      )}
      {!rows.length && <Empty icon="MapPin" title="Aucun site ne correspond" />}
    </>
  );
}

function DevicesTab({ prep, sum, onChange }: { prep: Prepared; sum: ReturnType<typeof summary>; onChange: () => void }) {
  const db = useStore((s) => s.db);
  const set = (g: Group, k: Partial<Group>) => (Object.assign(g, k), onChange());
  const inc = new Set(prep.groups.filter((g) => g.include).map((g) => g.key));
  const existing = [...prep.existing.values()].filter((x) => inc.has(prep.deviceGroup.get(x.atlasId)!));
  const others = prep.groups.filter((g) => !g.retained && g.count > 0);
  return (
    <>
      <div className="ar-h">Ce qui devient une fiche du référentiel</div>
      <table className="tbl">
        <thead>
          <tr>
            <th style={{ width: 40 }} />
            <th>Rôle dans Atlas</th>
            <th>Type de la fiche DynMapSI</th>
            <th>Nombre</th>
          </tr>
        </thead>
        <tbody>
          {[...prep.groups.filter((g) => g.retained), ...others.filter((g) => g.include)]
            .filter((g) => g.count > 0)
            .map((g) => (
              <tr key={g.key}>
                <td>
                  <input type="checkbox" checked={g.include} aria-label={`Reprendre ${g.label}`} onChange={(e) => set(g, { include: e.target.checked })} />
                </td>
                <td>{g.label}</td>
                <td>
                  <select className="ip-in" style={{ width: 240 }} value={g.kind} disabled={!g.include} onChange={(e) => set(g, { kind: e.target.value })}>
                    {INFRA_KINDS.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <b>{fr(g.count)}</b>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      {others.some((g) => !g.include) && (
        <>
          <div className="ar-h muted">Pas repris (décision du 14 décembre) : {fr(others.filter((g) => !g.include).reduce((n, g) => n + g.count, 0))} éléments</div>
          <div className="ar-chips">
            {others
              .filter((g) => !g.include)
              .map((g) => (
                <button key={g.key} className="ip-chip" onClick={() => set(g, { include: true })} title="Cocher pour le reprendre aussi">
                  ☐ {g.label} {fr(g.count)}
                </button>
              ))}
          </div>
        </>
      )}
      {(sum.noSite > 0 || sum.already > 0) && (
        <div className="ar-tip" style={{ margin: "0 14px 12px" }}>
          {sum.already > 0 && <div>{fr(sum.already)} équipement(s) déjà repris lors d'une reprise précédente : ignorés.</div>}
          {sum.noSite > 0 && <div>{fr(sum.noSite)} équipement(s) d'un site non repris ou à choisir : ignorés.</div>}
        </div>
      )}
      <div className="ar-h">Déjà au référentiel : {fr(existing.length)} fiche(s) reconnue(s) par leur nom ou leur adresse</div>
      {existing.length ? (
        <table className="tbl">
          <thead>
            <tr>
              <th>Dans Atlas</th>
              <th>Fiche existante</th>
              <th>Ce qui est ajouté</th>
            </tr>
          </thead>
          <tbody>
            {existing.slice(0, 100).map((x) => (
              <tr key={x.atlasId}>
                <td>
                  <b>{x.atlasName}</b>
                </td>
                <td>{db.entities[x.entity]?.name}</td>
                <td className="muted">{x.adds.length ? `${x.adds.join(" et ")} (vide jusqu'ici)` : "rien : la fiche est déjà complète"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted small" style={{ padding: "0 14px 12px" }}>
          Aucune : toutes les fiches seront nouvelles.
        </p>
      )}
      <p className="muted small" style={{ padding: "0 14px 12px" }}>
        Une fiche existante n'est jamais écrasée : seuls le site et l'adresse IP sont ajoutés, et seulement s'ils sont vides.
      </p>
    </>
  );
}

function IpTab({ prep }: { prep: Prepared }) {
  const db = useStore((s) => s.db);
  const target = new Map(prep.sites.map((r) => [r.key, r] as const));
  const nets = (prep.book.nets || []).filter((n) => !n.historic);
  const hist = (prep.book.nets || []).length - nets.length;
  if (!nets.length) return <Empty icon="Network" title="Aucun réseau dans cet export" />;
  return (
    <>
      <table className="tbl">
        <thead>
          <tr>
            <th>Site</th>
            <th>Réseau</th>
            <th>Plage</th>
            <th>VLAN</th>
            <th>Va dans</th>
          </tr>
        </thead>
        <tbody>
          {nets.map((n, i) => {
            const r = target.get(n.site);
            const t = r ? siteTarget(r) : "";
            return (
              <tr key={i}>
                <td>{r?.name || n.site}</td>
                <td>{prep.book.groups?.[n.group || ""]?.name || "—"}</td>
                <td className="mono">{n.cidr}</td>
                <td>{n.vlan ?? "—"}</td>
                <td className="small">{t ? `Adressage du « Plan logique : ${db.entities[t]?.name || r?.name} »` : <span className="muted">site non repris : ignoré</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small" style={{ padding: "8px 14px 12px" }}>
        Chaque réseau rejoint l'Adressage du schéma « Plan logique » de son site, créé s'il n'existe pas (privé à votre nom). Un réseau déjà présent n'est pas ajouté deux fois.
        {hist > 0 && ` ${hist} réseau(x) marqué(s) « historique » dans Atlas ne sont pas repris.`}
      </p>
    </>
  );
}
