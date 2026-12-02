import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { Badge, Bar, Card, EntityLink, Icon, Stat, fmtDate, openEntity } from "../ui/kit";
import { activeAlternatives, annualCost, bestExit, completeness, directionOf, euro, licenseUsage, monthlyCost, noticeDeadline, realUsers, riskScore } from "../model/solution";
import { go } from "../ui/nav";

// =====================================================================
// Coûts & dépendances : la vue « DynMap » intégrée à la cartographie.
// Combien coûtent nos solutions, quand faut-il agir sur les contrats,
// et de quoi dépendons-nous sans porte de sortie ?
// =====================================================================

const DEP = ["Faible", "Moyenne", "Élevée", "Vitale"] as const;
const EXIT = ["Simple", "Moyenne", "Difficile", "Aucune alternative"] as const;
const exitBucket = (f: Record<string, any>) => {
  const d = bestExit(f).difficulty;
  if (!activeAlternatives(f).length) return "Aucune alternative";
  if (d === undefined) return "Moyenne";
  return d <= 2 ? "Simple" : d === 3 ? "Moyenne" : "Difficile";
};
const days = (iso?: string) => (iso ? Math.round((new Date(iso + "T00:00:00Z").getTime() - Date.now()) / 86400000) : undefined);

export default function Costs() {
  const db = useStore((s) => s.db);
  const [cell, setCell] = useState<string>();
  const sols = useMemo(() => byType(db, "application").filter((a) => a.f.status !== "Décommissionnée" && a.f.validation !== "À valider"), [db]);

  const k = useMemo(() => {
    const annual = sols.reduce((s, a) => s + annualCost(a.f), 0);
    const outsideDsi = sols.filter((a) => ["Budget du service", "Carte bancaire", "Note de frais"].includes(a.f.funding) || a.f.managedBy === "Service métier" || a.f.managedBy === "Ne sait pas");
    const outsideCost = outsideDsi.reduce((s, a) => s + annualCost(a.f), 0);
    const deadlines = sols
      .map((a) => ({ a, end: a.f.contractEnd as string | undefined, notice: noticeDeadline(a.f) }))
      .filter((x) => x.end)
      .sort((x, y) => (x.notice || x.end!).localeCompare(y.notice || y.end!));
    const soon = deadlines.filter((x) => {
      const d = days(x.notice);
      return d !== undefined && d >= 0 && d <= 183;
    });
    const under = sols.filter((a) => {
      const u = licenseUsage(a.f);
      return u !== undefined && u < 70;
    });
    const unused = under.reduce((s, a) => {
      const total = Number(a.f.licensesTotal) || 0;
      const r = realUsers(a.f) || 0;
      return s + (total ? (monthlyCost(a.f) * (total - r)) / total : 0);
    }, 0);
    const trapped = sols.filter((a) => (a.f.criticality === "Vitale" || a.f.criticality === "Élevée") && !activeAlternatives(a.f).length);
    const ranked = [...sols].sort((x, y) => riskScore(y.f) - riskScore(x.f));
    const avgComp = sols.length ? Math.round(sols.reduce((s, a) => s + completeness(a.f).score, 0) / sols.length) : 0;
    return { annual, outsideDsi, outsideCost, deadlines, soon, under, unused, trapped, ranked, avgComp };
  }, [sols]);

  const matrix = useMemo(() => {
    const m = new Map<string, Entity[]>();
    for (const a of sols) {
      const key = `${a.f.criticality || "?"}|${exitBucket(a.f)}`;
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(a);
    }
    return m;
  }, [sols]);

  const byDirection = useMemo(() => {
    const m = new Map<string, { dir?: Entity; cost: number; n: number; comp: number }>();
    for (const a of sols) {
      const d = directionOf(db, a.f.ownerService);
      const key = d?.id || "—";
      const cur = m.get(key) || { dir: d, cost: 0, n: 0, comp: 0 };
      cur.cost += monthlyCost(a.f);
      cur.n += 1;
      cur.comp += completeness(a.f).score;
      m.set(key, cur);
    }
    return [...m.values()].sort((x, y) => y.cost - x.cost);
  }, [db, sols]);
  const maxDir = Math.max(1, ...byDirection.map((d) => d.cost));

  const companies = useMemo(() => {
    const list = Object.values(db.entities).filter((e) => e.type === "actor" && e.f.kind === "Société du groupe" && e.f.consolidation === "Intégration globale");
    const used = new Set(sols.flatMap((a) => [a.f.contractEntity, ...(a.f.userEntities || [])]).filter(Boolean));
    return { list, without: list.filter((c) => !used.has(c.id)) };
  }, [db, sols]);

  const cellList = cell ? matrix.get(cell) || [] : [];
  const unknown = [...matrix.entries()].filter(([x]) => x.startsWith("?|")).reduce((n, [, v]) => n + v.length, 0);

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Coûts & dépendances</h1>
          <p className="muted">Ce que coûtent nos solutions, les contrats sur lesquels agir, et les solutions dont nous dépendons sans porte de sortie.</p>
        </div>
      </div>

      <div className="stats">
        <Stat label="Coût mensuel total" value={euro(k.annual / 12)} sub={`${euro(k.annual)} par an · ${sols.length} solutions`} icon="Coins" tone="#0f172a" />
        <Stat label="Hors DSI" value={euro(k.outsideCost / 12)} sub={`par mois · ${k.outsideDsi.length} solutions payées ou gérées par les services`} icon="Euro" tone={k.outsideDsi.length ? "#d97706" : undefined} />
        <Stat label="Préavis dans moins de 6 mois" value={k.soon.length} sub="contrats à dénoncer ou renégocier" icon="CalendarX" tone={k.soon.length ? "#EF3125" : undefined} />
        <Stat label="Licences sous-utilisées" value={k.under.length} sub={`≈ ${euro(k.unused)} / mois de licences sans utilisateur`} icon="Gauge" tone={k.under.length ? "#d97706" : undefined} />
        <Stat label="Critiques sans alternative" value={k.trapped.length} sub="criticité vitale ou élevée, aucune solution de rechange" icon="TriangleAlert" tone={k.trapped.length ? "#EF3125" : undefined} />
        <Stat label="Fiches complètes" value={`${k.avgComp} %`} sub={<Bar value={k.avgComp} color={k.avgComp >= 75 ? "#018752" : "#d97706"} />} icon="ListChecks" />
      </div>

      <div className="grid-2">
        <Card title="Criticité et difficulté de sortie">
          <p className="muted small">Chaque case compte les solutions. En haut à droite : l'outil est critique et on ne sait pas en sortir. Cliquez une case pour voir les solutions.</p>
          <div className="dep-matrix">
            <div />
            {EXIT.map((x) => (
              <div key={x} className="dm-h">{x === "Aucune alternative" ? "Aucune alternative" : `Sortie ${x.toLowerCase()}`}</div>
            ))}
            {[...DEP].reverse().map((d) => (
              <React.Fragment key={d}>
                <div className="dm-r">Criticité {d.toLowerCase()}</div>
                {EXIT.map((x) => {
                  const key = `${d}|${x}`;
                  const n = matrix.get(key)?.length || 0;
                  const sev = (DEP.indexOf(d) + EXIT.indexOf(x)) / 6;
                  return (
                    <button key={key} className={`dm-c ${cell === key ? "on" : ""}`} disabled={!n} onClick={() => setCell(cell === key ? undefined : key)} style={{ background: n ? `rgba(239,49,37,${0.08 + sev * 0.55})` : undefined, color: n && sev > 0.6 ? "#fff" : undefined }}>
                      {n || ""}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
          {unknown > 0 && <p className="muted small mt-s">{unknown} solution(s) sans criticité renseignée ne figurent pas dans la grille.</p>}
          {cell && (
            <div className="row wrap gap-s mt-s">
              {cellList.map((a) => (
                <EntityLink key={a.id} e={a} />
              ))}
            </div>
          )}
        </Card>

        <Card title="Coût mensuel par direction (service propriétaire)">
          <div className="hbars wide">
            {byDirection.map((d) => (
              <div key={d.dir?.id || "none"} className="hbar" title={`${d.n} solution(s) · fiches complètes à ${Math.round(d.comp / d.n)} %`}>
                <span className="small">{d.dir ? d.dir.name : <i className="muted">Sans service propriétaire</i>}</span>
                <div className="hbar-t">
                  <div style={{ width: `${(d.cost / maxDir) * 100}%` }} />
                </div>
                <b className="small">{euro(d.cost)}</b>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title={<>Échéances des contrats <Badge color="#475569">{k.deadlines.length}</Badge></>}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Solution</th>
              <th>Société titulaire</th>
              <th>Échéance</th>
              <th>Dénoncer avant le</th>
              <th>Reconduction</th>
              <th className="num">Coût annuel</th>
            </tr>
          </thead>
          <tbody>
            {k.deadlines.map(({ a, end, notice }) => {
              const d = days(notice);
              return (
                <tr key={a.id} className="clickable" onClick={() => openEntity(a.id)}>
                  <td>
                    <b>{a.name}</b>
                    {a.f.editor && <div className="muted small">{a.f.editor}</div>}
                  </td>
                  <td>{a.f.contractEntity ? db.entities[a.f.contractEntity]?.name : <span className="muted">—</span>}</td>
                  <td>{fmtDate(end)}</td>
                  <td>
                    {fmtDate(notice)}{" "}
                    {d !== undefined && (d < 0 ? <Badge color="#94a3b8" title="Le délai de préavis est passé : le contrat court jusqu'à l'échéance (ou se reconduit s'il est tacite)">délai passé</Badge> : d <= 90 ? <Badge color="#EF3125">dans {d} j</Badge> : d <= 183 ? <Badge color="#d97706">dans {d} j</Badge> : null)}
                  </td>
                  <td>{a.f.tacitRenewal ? "Tacite" : a.f.tacitRenewal === false ? "Non" : <span className="muted">—</span>}</td>
                  <td className="num">{euro(annualCost(a.f))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <div className="grid-2">
        <Card title="Solutions les plus risquées (dépendance)">
          <p className="muted small">Score sur 100 : criticité, monopole, alternatives, reprise, PRA, sauvegarde, réversibilité, pérennité de l'éditeur et gestion hors DSI.</p>
          <table className="tbl compact">
            <thead>
              <tr>
                <th>Solution</th>
                <th>Score</th>
                <th>Sortie</th>
                <th className="num">Coût / mois</th>
              </tr>
            </thead>
            <tbody>
              {k.ranked.slice(0, 10).map((a) => {
                const r = riskScore(a.f);
                const ex = bestExit(a.f);
                return (
                  <tr key={a.id} className="clickable" onClick={() => openEntity(a.id)}>
                    <td>{a.name}</td>
                    <td>
                      <div className="row gap-s">
                        <Bar value={r} color={r >= 60 ? "#EF3125" : r >= 35 ? "#d97706" : "#018752"} />
                        <span className="small">{r}</span>
                      </div>
                    </td>
                    <td className="small">{activeAlternatives(a.f).length ? (ex.weeks !== undefined ? `${ex.weeks} sem.` : "chiffrage à faire") : <span style={{ color: "#EF3125" }}>aucune</span>}</td>
                    <td className="num">{monthlyCost(a.f) ? euro(monthlyCost(a.f)) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <div className="stack">
          <Card title="Licences sous-utilisées (moins de 70 %)">
            {k.under.length === 0 ? (
              <p className="muted small">Aucune licence sous-utilisée parmi les fiches renseignées.</p>
            ) : (
              <ul className="alerts">
                {k.under.map((a) => (
                  <li key={a.id}>
                    <Icon name="Gauge" style={{ color: "#d97706" }} />
                    <div className="grow">
                      <EntityLink e={a} />
                      <div className="muted small">
                        {realUsers(a.f)} utilisateurs réels pour {a.f.licensesTotal} licences ({licenseUsage(a.f)?.toLocaleString("fr-FR")} %)
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Sociétés du groupe sans solution rattachée">
            <p className="muted small">
              {companies.without.length} société(s) consolidée(s) en intégration globale sur {companies.list.length} n'apparaissent ni comme titulaire d'un contrat ni comme utilisatrice. C'est souvent un trou du recensement, pas une absence réelle d'outils.
            </p>
            <div className="row wrap gap-s">
              {companies.without.slice(0, 30).map((c) => (
                <EntityLink key={c.id} e={c} />
              ))}
            </div>
          </Card>
          <Card title="Hors DSI" actions={<button className="btn btn-sm" onClick={() => go("referentiel", { type: "application" })}>Voir le référentiel</button>}>
            <ul className="alerts">
              {k.outsideDsi.map((a) => (
                <li key={a.id}>
                  <Icon name="Building2" style={{ color: "#64748b" }} />
                  <div className="grow">
                    <EntityLink e={a} />
                    <div className="muted small">
                      {a.f.managedBy} · payé par {a.f.funding?.toLowerCase() || "?"} · {monthlyCost(a.f) ? euro(monthlyCost(a.f)) + " / mois" : "coût inconnu"}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
