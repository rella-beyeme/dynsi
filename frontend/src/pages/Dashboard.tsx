import { completeness, directionOf, euro, isolatedCritical, monthlyCost, solTypeLabel } from "../model/solution";
import { interviewSummary } from "../ui/InterviewTracker";
import { fieldsFor } from "../model/schema";
import React, { useMemo } from "react";
import { byType, useStore } from "../model/store";
import type { DB, Entity } from "../model/types";
import { CRIT_COLOR, TYPES, VENDOR_QUESTIONS, riskScore } from "../model/schema";
import { Badge, Bar, Card, EntityLink, Icon, Stat, fmtDate } from "../ui/kit";
import { go } from "../ui/nav";
import { collectReport, pct } from "../model/collect";
import { collectReportCSV, openCollectReport } from "../ui/CollectReport";

/** Complétude d'une fiche Solution : les 10 questions DynMap (10 % chacune). */
export function appCompleteness(_db: DB, a: Entity) {
  return completeness(a.f);
}

export function vendorScore(db: DB, id: string) {
  const ans = db.vendorAnswers[id];
  if (!ans?.length) return undefined;
  const pts = ans.reduce((s, a) => s + (a.answer === "Oui" ? 1 : a.answer === "Partiel" ? 0.5 : 0), 0);
  return Math.round((pts / VENDOR_QUESTIONS.length) * 100);
}

export default function Dashboard() {
  const db = useStore((s) => s.db);
  const canWrite = useStore((s) => s.canWrite);
  const role = useStore((s) => s.role);
  const username = useStore((s) => s.username);
  const validate = useStore((s) => s.validateEntity);
  const reviewEntity = useStore((s) => s.reviewEntity);
  const [showAllDecl, setShowAllDecl] = React.useState(false);
  const reviews = Object.values(db.entities).filter((e) => e.type === "application" && e.f.review).sort((a, b) => String(b.f.reviewAt).localeCompare(String(a.f.reviewAt)));
  const declared = Object.values(db.entities).filter((e) => e.type === "application" && e.f.validation === "À valider");
  const mine = role() === "declarant" ? declared.filter((e) => e.f.declaredBy === username()) : [];
  const k = useMemo(() => {
    const apps = byType(db, "application");
    const prod = apps.filter((a) => a.f.status === "En production");
    const flows = byType(db, "flow");
    const unq = flows.filter((f) => !(f.f.data || []).length);
    const clear = flows.filter((f) => f.f.encrypted === false);
    const infra = byType(db, "infra");
    const eos = infra.filter((i) => i.f.eos && new Date(i.f.eos) < new Date() && i.f.status !== "Décommissionné");
    const risks = byType(db, "risk");
    const high = risks.filter((r) => riskScore(r.f) >= 9);
    const nisReqs = db.requirements.filter((r) => r.frameworkId === "fw-nis2").map((r) => r.id);
    const nisA = db.assessments.filter((a) => nisReqs.includes(a.requirementId) && a.status !== "Non évalué" && a.status !== "Non applicable");
    const conf = nisA.filter((a) => a.status === "Conforme").length + nisA.filter((a) => a.status === "Partiel").length * 0.5;
    const pending = db.discovery.filter((d) => d.status === "À qualifier");
    // Indicateurs calculés sur les solutions encore actives, validées ou non (point 83)
    const live = apps.filter((a) => a.f.status !== "Décommissionnée");
    const completeness = live.length ? Math.round(live.reduce((s, a) => s + appCompleteness(db, a).score, 0) / live.length) : 0;
    const monthly = live.reduce((s, a) => s + monthlyCost(a.f), 0);
    const pendingLive = live.filter((a) => a.f.validation === "À valider").length;
    const orphanApps = apps.filter((a) => !a.f.ownerService);
    const vendors = byType(db, "vendor");
    const weakVendors = vendors.filter((v) => (v.f.criticality === "Élevée" || v.f.criticality === "Vitale") && (vendorScore(db, v.id) ?? 0) < 60);
    const isolated = apps.map((a) => [a, isolatedCritical(a)] as const).filter(([, why]) => why.length);
    const incomplete = apps.filter((a) => a.f.status !== "Décommissionnée" && appCompleteness(db, a).score < 50).sort((x, y) => appCompleteness(db, x).score - appCompleteness(db, y).score);
    return { apps, live, monthly, pendingLive, prod, flows, unq, clear, infra, eos, risks, high, nisA, conf, pending, completeness, orphanApps, vendors, weakVendors, isolated, incomplete };
  }, [db]);

  const domains = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of k.live) {
      const d = directionOf(db, a.f.ownerService);
      const n = d?.f.kind === "Direction" ? d.name : "Direction non renseignée";
      m.set(n, (m.get(n) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [db, k.live]);
  const maxDom = Math.max(...domains.map((d) => d[1]), 1);
  const nisPct = k.nisA.length ? Math.round((k.conf / k.nisA.length) * 100) : 0;

  const alerts: { icon: string; tone: string; text: React.ReactNode; e?: Entity; action?: () => void }[] = [
    ...k.isolated.map(([a, why]) => ({ icon: "TriangleAlert", tone: "#EF3125", text: <>Outil critique isolé ({a.f.criticality?.toLowerCase()}) : {why.join(", ")}</>, e: a })),
    ...k.eos.map((i) => ({ icon: "CalendarX", tone: "#EF3125", text: <>Hors support éditeur depuis le {fmtDate(i.f.eos)}</>, e: i })),
    ...k.clear.map((f) => ({ icon: "LockOpen", tone: "#EF3125", text: <>Flux non chiffré{(f.f.data || []).some((d: string) => db.entities[d]?.f.personal) ? " transportant des données personnelles" : ""}</>, e: f })),
    ...k.high.map((r) => ({ icon: "ShieldAlert", tone: "#d97706", text: <>Risque élevé (score {riskScore(r.f)}), résiduel {r.f.residual}</>, e: r })),
    ...k.orphanApps.map((a) => ({ icon: "UserX", tone: "#d97706", text: <>Aucun propriétaire désigné</>, e: a })),
    ...k.weakVendors.map((v) => ({ icon: "Handshake", tone: "#d97706", text: <>Fournisseur critique, score sécurité {vendorScore(db, v.id) ?? "non évalué"} %</>, e: v })),
    ...k.incomplete.map((a) => {
      const c = appCompleteness(db, a);
      return { icon: "ListChecks", tone: "#d97706", text: <>Fiche complète à {c.score} % : manque {c.missing.slice(0, 3).join(", ")}{c.missing.length > 3 ? "…" : ""}</>, e: a };
    }),
  ];

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Tableau de bord</h1>
          <p className="muted">Vue d'ensemble de la cartographie, de sa qualité et des points d'attention NIS 2.</p>
        </div>
        <div className="row gap-s">
          <button className="btn" onClick={() => go("carto")}>
            <Icon name="Network" /> Que voulez-vous savoir ?
          </button>
          {k.pending.length > 0 && (
            <button className="btn btn-primary" onClick={() => go("decouverte")}>
              <Icon name="Radar" /> {k.pending.length} élément(s) découverts à qualifier
            </button>
          )}
        </div>
      </div>

      {(db.pendingAccess || []).length > 0 && (
        <div className="callout warn mb">
          <Icon name="UserRoundPlus" />
          <div className="grow">
            <b>{db.pendingAccess!.length} personne(s) se sont connectées et attendent un accès</b> :{" "}
            {db.pendingAccess!.slice(0, 5).map((p) => p.display_name || p.username).join(", ")}
            {db.pendingAccess!.length > 5 ? "…" : ""}. Elles ne voient rien tant que vous ne leur donnez pas de rôle.
          </div>
          <button className="btn btn-sm btn-primary" onClick={() => go("parametres", { section: "demandes" })}>
            Donner les accès
          </button>
        </div>
      )}

      {canWrite("validate") && <CollectCard />}

      {canWrite("validate") && declared.length > 0 && (
        <div id="a-confirmer" style={{ scrollMarginTop: 80 }}>
        <Card title={<>Fiches à confirmer <Badge color="#b45309">{declared.length}</Badge></>} className="mb">
          <p className="muted small">Solutions pré-remplies par la DSI ou déclarées par les référents métier. Vérifiez la fiche avec la direction concernée (voir « Qui utilise quoi ? »), complétez-la, puis validez-la. En attendant, elle compte déjà dans les coûts et les tableaux de bord, avec la mention « non validée ».</p>
          <ul className="alerts">
            {(showAllDecl ? declared : declared.slice(0, 6)).map((e) => (
              <li key={e.id}>
                <Icon name="Hourglass" style={{ color: "#b45309" }} />
                <div className="grow">
                  <EntityLink e={e} />
                  <div className="muted small">
                    {solTypeLabel(e.f) || "Type non précisé"} · déclarée par {e.f.declaredByName || e.f.declaredBy || "?"}
                    {e.f.ownerService && db.entities[e.f.ownerService] ? ` · ${db.entities[e.f.ownerService].name}` : ""}
                  </div>
                </div>
                <button className="btn btn-sm btn-primary" onClick={() => validate(e.id)}>
                  Valider
                </button>
              </li>
            ))}
          </ul>
          {declared.length > 6 && (
            <button className="link mt-s" onClick={() => setShowAllDecl(!showAllDecl)}>
              {showAllDecl ? "Réduire" : `Voir les ${declared.length - 6} autres`}
            </button>
          )}
        </Card>
        </div>
      )}
      {canWrite("validate") && reviews.length > 0 && (
        <Card title={<>Modifications des déclarants à relire <Badge color="#0e7490">{reviews.length}</Badge></>} className="mb">
          <p className="muted small">Les déclarants modifient les fiches existantes : la modification s'applique tout de suite et passe au journal. Relisez-la, ou posez une question au déclarant.</p>
          <ul className="alerts">
            {reviews.slice(0, 8).map((e) => (
              <li key={e.id}>
                <Icon name={e.f.review === "Question" ? "MessageCircleQuestion" : "Eye"} style={{ color: e.f.review === "Question" ? "#7c3aed" : "#0e7490" }} />
                <div className="grow">
                  <EntityLink e={e} />
                  <div className="muted small">
                    {e.f.review === "Question" ? (e.f.dsiAnswer ? "réponse reçue · " : "question en attente de réponse · ") : ""}
                    {e.f.reviewByName || e.f.reviewBy} le {fmtDate(e.f.reviewAt, true)}
                    {e.f.reviewFields?.length ? ` · ${e.f.reviewFields.slice(0, 4).map((x: string) => fieldsFor("application").find((d) => d.key === x)?.label || x).join(", ")}` : ""}
                  </div>
                </div>
                {e.f.review !== "Question" && (
                  <button className="btn btn-sm" onClick={() => reviewEntity(e.id, "done")}>
                    Revue
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {role() === "declarant" && (
        <Card title="Mes déclarations" className="mb" actions={<button className="btn btn-sm btn-primary" onClick={() => (window as any).__create("application")}>Déclarer une solution</button>}>
          <p className="muted small">Déclarez les outils utilisés dans votre service, y compris ceux payés par carte bancaire ou gérés sans la DSI. La DSI valide chaque déclaration ; vous pouvez la modifier tant qu'elle est en attente.</p>
          {mine.length === 0 ? (
            <p className="muted small">Aucune déclaration en attente.</p>
          ) : (
            <div className="row wrap gap-s">
              {mine.map((e) => (
                <EntityLink key={e.id} e={e} />
              ))}
            </div>
          )}
        </Card>
      )}
      <div className="stats">
        <Stat label="Solutions en production" value={k.prod.length} sub={`${k.apps.length} au total · ${k.apps.filter((a) => a.f.criticality === "Vitale").length} vitales`} icon="AppWindow" tone="#0f172a" onClick={() => go("referentiel", { type: "application" })} />
        <Stat label="Coût mensuel des solutions" value={euro(k.monthly)} sub={k.pendingLive ? `y compris ${k.pendingLive} fiche(s) non validée(s)` : "voir coûts et dépendances"} icon="Coins" onClick={() => go("couts")} />
        <Stat label="Complétude des fiches" value={`${k.completeness} %`} sub={<Bar value={k.completeness} color={k.completeness > 75 ? "#018752" : "#d97706"} />} icon="ListChecks" onClick={() => go("referentiel", { type: "application" })} />
        <Stat label="Conformité NIS 2" value={`${nisPct} %`} sub={`${k.nisA.length} évaluations réalisées`} icon="ShieldCheck" tone={nisPct < 60 ? "#EF3125" : "#018752"} onClick={() => go("conformite")} />
        <Stat label="Risques élevés" value={k.high.length} sub={`${k.risks.length} risques au registre`} icon="ShieldAlert" tone={k.high.length ? "#EF3125" : undefined} onClick={() => go("risques")} />
        <Stat label="Outils critiques isolés" value={k.isolated.length} sub="vitaux ou élevés, sans repli ni relais technique" icon="TriangleAlert" tone={k.isolated.length ? "#EF3125" : undefined} onClick={() => go("referentiel", { type: "application" })} />
        <Stat label="Systèmes hors support" value={k.eos.length} sub={`${k.infra.length} composants d'infrastructure`} icon="CalendarX" tone={k.eos.length ? "#EF3125" : undefined} onClick={() => go("referentiel", { type: "infra" })} />
      </div>

      <div className="grid-2">
        <Card title={<>Points d'attention <Badge color="#EF3125">{alerts.length}</Badge></>}>
          <ul className="alerts">
            {alerts.slice(0, 15).map((a, i) => (
              <li key={i}>
                <Icon name={a.icon} style={{ color: a.tone }} />
                <div className="grow">
                  <EntityLink e={a.e} />
                  <div className="muted small">{a.text}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <div className="stack">
          <Card title="Découverte automatique" actions={<button className="btn btn-sm" onClick={() => go("decouverte")}>Ouvrir</button>}>
            <div className="disc-sum">
              {[
                { l: "VM / serveurs orphelins", n: k.pending.filter((d) => d.signal === "orpheline").length, c: "#EF3125", i: "Ghost" },
                { l: "Logiciels hors catalogue", n: k.pending.filter((d) => d.signal === "shadow-it").length, c: "#d97706", i: "EyeOff" },
                { l: "Flux réseau non documentés", n: k.pending.filter((d) => d.kind === "flux").length, c: "#0e7490", i: "Cable" },
                { l: "Traitements ETL à rattacher", n: k.pending.filter((d) => d.kind === "traitement-etl").length, c: "#7c3aed", i: "Workflow" },
              ].map((x) => (
                <div key={x.l} className="disc-cell">
                  <Icon name={x.i} style={{ color: x.c }} />
                  <b style={{ color: x.c }}>{x.n}</b>
                  <span className="small muted">{x.l}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Solutions par direction propriétaire">
            <div className="hbars">
              {domains.map(([d, n]) => (
                <div key={d} className="hbar">
                  <span className="small">{d}</span>
                  <div className="hbar-t">
                    <div style={{ width: `${(n / maxDom) * 100}%` }} />
                  </div>
                  <b className="small">{n}</b>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <div className="grid-2">
        <Card title="Inventaire par couche">
          <div className="layers">
            {(["application", "data", "infra", "site", "actor", "vendor"] as const).map((t) => (
              <button key={t} className="layer" onClick={() => go("referentiel", { type: t })} style={{ borderLeftColor: TYPES[t].color }}>
                <Icon name={TYPES[t].icon} style={{ color: TYPES[t].color }} />
                <span className="grow">{TYPES[t].plural}</span>
                <b>{byType(db, t).length}</b>
              </button>
            ))}
          </div>
        </Card>
        <Card title="Activité récente" actions={<button className="btn btn-sm" onClick={() => go("journal")}>Journal</button>}>
          <ul className="timeline compact">
            {db.audit.slice(0, 7).map((a) => (
              <li key={a.id}>
                <span className="t-dot" />
                <div>
                  <span className="small">
                    <b>{a.by}</b> · {a.action} · {a.targetId && db.entities[a.targetId] ? <EntityLink e={db.entities[a.targetId]} /> : a.target}
                  </span>
                  <div className="muted small">
                    {fmtDate(a.at, true)} {a.detail && `— ${a.detail}`}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <div className="muted small legend-crit">
        Criticité :{" "}
        {Object.entries(CRIT_COLOR).map(([k2, c]) => (
          <span key={k2}>
            <span className="dot" style={{ background: c }} /> {k2}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Bilan de la collecte par direction (point 82), exportable pour la direction générale.
 * Maquette validée le 18 décembre : quatre chiffres clés, puis une barre par direction.
 */
function CollectCard() {
  const db = useStore((s) => s.db);
  const notify = useStore((s) => s.notify);
  const { rows, all } = useMemo(() => collectReport(db), [db]);
  const iv = useMemo(() => interviewSummary(db), [db]);
  if (!all.total) return null;
  const none = rows.find((r) => r.id === "__none");
  const list = rows.filter((r) => r.id !== "__none").sort((x, y) => y.total - x.total || x.name.localeCompare(y.name, "fr"));
  const max = Math.max(1, ...list.map((r) => r.total));
  const dirCount = list.filter((r) => r.id !== "__all").length;
  const essPct = pct(all.essentialsOk, all.total);
  const toValidate = () => document.getElementById("a-confirmer")?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <section className="card mb cb">
      <header className="cb-h">
        <h3>Bilan de la collecte</h3>
        <button className="btn btn-sm" onClick={() => collectReportCSV(db)}>
          <Icon name="Download" size={14} /> Excel (CSV)
        </button>
        <button className="btn btn-sm" onClick={() => openCollectReport(db) || notify("Autorisez l'ouverture de fenêtres pour ce site", "warn")}>
          <Icon name="FileDown" size={14} /> À imprimer ou en PDF
        </button>
      </header>
      <div className="cb-tiles">
        <div className="cb-tile">
          <span>Fiches recensées</span>
          <b>{all.total}</b>
          <small>
            dans {dirCount} direction{dirCount > 1 ? "s" : ""}
          </small>
        </div>
        <div className="cb-tile">
          <span>L'essentiel complété</span>
          <b>{essPct} %</b>
          <small>
            {all.essentialsOk} fiche{all.essentialsOk > 1 ? "s" : ""} sur {all.total}
          </small>
          <i className="cb-meter">
            <i style={{ width: `${essPct}%` }} />
          </i>
        </div>
        <div className="cb-tile">
          <span>À valider</span>
          <b className={all.toValidate ? "warn" : ""}>{all.toValidate}</b>
          <small>déclarations en attente</small>
          {all.toValidate > 0 && (
            <button className="cb-link" onClick={toValidate}>
              Valider →
            </button>
          )}
        </div>
        <div className="cb-tile">
          <span>Entretiens</span>
          <b>
            {iv.done} / {iv.total}
          </b>
          <small>
            directions{iv.planned ? ` · ${iv.planned} rendez-vous calé${iv.planned > 1 ? "s" : ""}` : ""}
          </small>
          <i className="cb-meter dark">
            <i style={{ width: `${pct(iv.done, iv.total)}%` }} />
          </i>
          <button className="cb-link" onClick={() => go("parametres", { section: "collecte" })}>
            Voir le suivi →
          </button>
        </div>
      </div>
      <div className="cb-legend">
        <b>Par direction</b>
        <span>
          <i className="ok" /> essentiel complété
        </span>
        <span>
          <i /> reste à compléter
        </span>
        <span className="muted">· longueur = nombre de fiches</span>
      </div>
      {list.map((r) => (
        <div key={r.id} className="cb-row">
          <div className="cb-name">{r.name}</div>
          <div className="cb-barcell">
            <i className="cb-bar" style={{ width: `${(100 * r.total) / max}%` }} title={`${r.essentialsOk} fiche(s) sur ${r.total} avec l'essentiel complété`}>
              <i style={{ width: `${pct(r.essentialsOk, r.total)}%` }} />
            </i>
            <span>
              <b>{r.essentialsOk}</b> / {r.total}
            </span>
          </div>
          <div className="cb-pills">
            {r.toValidate > 0 && <span className="cb-pill warn">{r.toValidate} à valider</span>}
            {r.dsiToDo > 0 && (
              <button className="cb-pill dsi" title="Hébergement, sécurité, PRA ou coût à compléter par la DSI" onClick={() => go("referentiel", { type: "application", dsi: "1" })}>
                {r.dsiToDo} DSI
              </button>
            )}
            {!r.toValidate && !r.dsiToDo && <span className="cb-done">✓ rien en attente</span>}
          </div>
        </div>
      ))}
      {none && (
        <div className="cb-alert">
          <span>
            <b>
              {none.total} fiche{none.total > 1 ? "s" : ""} sans direction
            </b>{" "}
            : à rattacher pour qu'elle{none.total > 1 ? "s comptent" : " compte"} dans le bilan.
          </span>
          <button className="link-plain" onClick={() => go("referentiel", { type: "application", dir: "__none", vue: "tout" })}>
            Les voir
          </button>
        </div>
      )}
      <p className="cb-foot">L'essentiel : qui l'utilise, son coût et sa criticité. « DSI » : hébergement, sécurité, PRA ou coût à compléter par la DSI.</p>
    </section>
  );
}
