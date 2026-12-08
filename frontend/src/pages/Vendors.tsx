import React, { useEffect, useState } from "react";
import { byType, useStore } from "../model/store";
import type { VendorAnswer } from "../model/types";
import { VENDOR_QUESTIONS } from "../model/schema";
import { Badge, Bar, Btn, Card, Crit, EntityLink, Icon, Modal, fmtDate, openEntity } from "../ui/kit";
import { vendorScore } from "./Dashboard";
import { annualCost, euro } from "../model/solution";

const scoreColor = (s?: number) => (s === undefined ? "#94a3b8" : s >= 80 ? "#018752" : s >= 60 ? "#d97706" : "#EF3125");

export default function Vendors() {
  const db = useStore((s) => s.db);
  const save = useStore((s) => s.saveVendorAnswers);
  const notify = useStore((s) => s.notify);
  const vendors = byType(db, "vendor");
  // L'évaluation d'un fournisseur s'ouvre dans une fenêtre au centre, au clic sur sa ligne
  const [sel, setSel] = useState<string | undefined>();
  const v = sel ? db.entities[sel] : undefined;
  const [answers, setAnswers] = useState<VendorAnswer[]>([]);
  useEffect(() => {
    setAnswers(VENDOR_QUESTIONS.map((q) => db.vendorAnswers[sel || ""]?.find((a) => a.questionId === q.id) || { questionId: q.id, answer: "—" }));
  }, [sel]);
  const provided = (id: string) => db.relations.filter((r) => r.kind === "provided_by" && r.to === id).map((r) => db.entities[r.from]).filter(Boolean);
  const actions = answers.filter((a) => a.answer === "Non" || a.answer === "Partiel").map((a) => ({ a, q: VENDOR_QUESTIONS.find((q) => q.id === a.questionId)! }));
  const draftScore = (() => {
    const pts = answers.reduce((s, a) => s + (a.answer === "Oui" ? 1 : a.answer === "Partiel" ? 0.5 : 0), 0);
    return answers.some((a) => a.answer !== "—") ? Math.round((pts / VENDOR_QUESTIONS.length) * 100) : undefined;
  })();

  const sendQuestionnaire = () => {
    if (!v) return;
    const body = `Bonjour,\n\nDans le cadre de nos obligations NIS 2 (sécurité de la chaîne d'approvisionnement), merci de répondre au questionnaire ci-dessous et de joindre les justificatifs.\n\n${VENDOR_QUESTIONS.map((q, i) => `${i + 1}. [${q.theme}] ${q.text}\n   Réponse (Oui / Partiel / Non) :\n   Justificatif :`).join("\n\n")}\n\nCordialement,`;
    location.href = `mailto:?subject=${encodeURIComponent(`Questionnaire sécurité fournisseur – ${v.name}`)}&body=${encodeURIComponent(body)}`;
  };

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Fournisseurs</h1>
          <p className="muted">Cartographie des tiers, évaluation sécurité et plan d'action — exigence NIS 2 de sécurité de la chaîne d'approvisionnement.</p>
        </div>
        <Btn kind="primary" icon="Plus" onClick={() => (window as any).__create("vendor")}>
          Fournisseur
        </Btn>
      </div>
      <EditorDependency />
      <div>
        <Card pad={false}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Fournisseur</th>
                <th>Criticité</th>
                <th>Accès au SI</th>
                <th>Fin de contrat</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody>
              {vendors.map((x) => {
                const sc = vendorScore(db, x.id);
                return (
                  <tr key={x.id} className={`clickable ${sel === x.id ? "sel" : ""}`} onClick={() => setSel(x.id)}>
                    <td>
                      <div className="cell-name">{x.name}</div>
                      <div className="muted small">{provided(x.id).length} objet(s) fourni(s)</div>
                    </td>
                    <td>
                      <Crit v={x.f.criticality} />
                    </td>
                    <td className="small">{x.f.access}</td>
                    <td className="small">{fmtDate(x.f.contractEnd)}</td>
                    <td style={{ minWidth: 110 }}>
                      <div className="row gap-s">
                        <Bar value={sc ?? 0} color={scoreColor(sc)} />
                        <b className="small" style={{ color: scoreColor(sc) }}>
                          {sc !== undefined ? `${sc}%` : "—"}
                        </b>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        {v && (
          <Modal
            wide
            onClose={() => setSel(undefined)}
            title={
              <span className="row gap-s">
                {v.name} <Badge color={scoreColor(draftScore)}>{draftScore !== undefined ? `${draftScore} %` : "non évalué"}</Badge>
              </span>
            }
            footer={
              <>
                <Btn icon="PanelRightOpen" onClick={() => (setSel(undefined), openEntity(v.id))}>
                  Ouvrir la fiche
                </Btn>
                <Btn icon="Send" onClick={sendQuestionnaire}>
                  Envoyer le questionnaire
                </Btn>
                <span className="grow" />
                <Btn kind="primary" icon="Check" onClick={() => (save(v.id, answers), notify("Évaluation enregistrée"))}>
                  Enregistrer l'évaluation
                </Btn>
              </>
            }
          >
            <div className="stack">
              <div className="row wrap gap-s">
                {provided(v.id).map((e) => (
                  <EntityLink key={e.id} e={e} />
                ))}
              </div>
              <ol className="quest">
                {VENDOR_QUESTIONS.map((q, i) => {
                  const a = answers[i] || { questionId: q.id, answer: "—" };
                  return (
                    <li key={q.id}>
                      <div className="small muted">{q.theme}</div>
                      <div>{q.text}</div>
                      <div className="row gap-s">
                        <div className="seg xs">
                          {(["Oui", "Partiel", "Non"] as const).map((x) => (
                            <button key={x} className={a.answer === x ? `on ans-${x}` : ""} onClick={() => setAnswers((p) => p.map((y, k) => (k === i ? { ...y, answer: y.answer === x ? "—" : x } : y)))}>
                              {x}
                            </button>
                          ))}
                        </div>
                        <input className="grow" placeholder="Justificatif (certificat, rapport, clause…)" value={a.evidence || ""} onChange={(e) => setAnswers((p) => p.map((y, k) => (k === i ? { ...y, evidence: e.target.value } : y)))} />
                      </div>
                    </li>
                  );
                })}
              </ol>
              {actions.length > 0 && (
                <div>
                  <div className="group-t">
                    <Icon name="ListTodo" size={14} /> Plan d'action généré
                  </div>
                  <ul className="plan">
                    {actions.map(({ a, q }) => (
                      <li key={q.id}>
                        <Badge color={a.answer === "Non" ? "#EF3125" : "#d97706"}>{a.answer === "Non" ? "Prioritaire" : "À compléter"}</Badge> {q.theme} : obtenir un engagement ou un justificatif — « {q.text.replace(/ \?$/, "")} »
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </Modal>
        )}
      </div>
    </div>
  );
}


/**
 * Point 38 : dépendance à un éditeur. Par éditeur (champ « Éditeur » des fiches
 * et liens « fourni par ») : nombre de solutions, coût total, solutions critiques.
 * Alerte quand un éditeur porte beaucoup d'outils ou une grosse part du coût
 * (cas PC Soft / WinDev : de 20 000 à 170 000 € par an).
 */
function EditorDependency() {
  const db = useStore((s) => s.db);
  const [all, setAll] = useState(false);
  const rows = React.useMemo(() => {
    const key = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(sas|sa|sarl|inc|ltd|gmbh)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
    const groups = new Map<string, { name: string; apps: Set<string> }>();
    const add = (name: string, app: string) => {
      const k = key(name);
      if (!k) return;
      if (!groups.has(k)) groups.set(k, { name, apps: new Set() });
      groups.get(k)!.apps.add(app);
    };
    const apps = byType(db, "application").filter((a) => a.f.status !== "Décommissionnée");
    for (const a of apps) {
      if (a.f.editor) add(String(a.f.editor), a.id);
      for (const r of db.relations) if (r.kind === "provided_by" && r.from === a.id && db.entities[r.to]) add(db.entities[r.to].name, a.id);
      // Applications portées par une plateforme (WinDev) : elles comptent pour l'éditeur de la plateforme
    }
    const total = apps.reduce((s, a) => s + annualCost(a.f), 0) || 1;
    return [...groups.values()]
      .map((g) => {
        const list = [...g.apps].map((id) => db.entities[id]);
        const hosted = list.reduce((s, a) => s + (Array.isArray(a.f.hostedApps) ? a.f.hostedApps.length : 0), 0);
        const cost = list.reduce((s, a) => s + annualCost(a.f), 0);
        const critical = list.filter((a) => ["Vitale", "Élevée"].includes(a.f.criticality)).length + list.reduce((s, a) => s + (Array.isArray(a.f.hostedApps) ? a.f.hostedApps.filter((x: any) => x.critical).length : 0), 0);
        const share = Math.round((100 * cost) / total);
        const alert = list.length + hosted >= 5 || share >= 20 || (critical >= 3 && list.length >= 3);
        return { name: g.name, list, hosted, cost, critical, share, alert };
      })
      .filter((g) => g.list.length + g.hosted >= 2 || g.cost > 0)
      .sort((a, b) => Number(b.alert) - Number(a.alert) || b.list.length + b.hosted - (a.list.length + a.hosted) || b.cost - a.cost);
  }, [db]);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <Card title={<>Dépendance aux éditeurs {rows.some((r) => r.alert) && <Badge color="#EF3125">{rows.filter((r) => r.alert).length} à surveiller</Badge>}</>} className="mb">
      <p className="muted small">
        Combien d'outils et quelle part du coût reposent sur un même éditeur. Un éditeur qui porte beaucoup d'outils peut imposer ses prix (cas PC Soft : de 20 000 à 170 000 € par an) : c'est là qu'une solution de rechange compte le plus.
      </p>
      <table className="tbl compact">
        <thead>
          <tr>
            <th>Éditeur</th>
            <th className="num">Solutions</th>
            <th className="num">Dont critiques</th>
            <th className="num">Coût annuel</th>
            <th className="num">Part du coût</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((g) => (
            <tr key={g.name}>
              <td>
                <b>{g.name}</b> {g.alert && <Badge color="#EF3125">concentration</Badge>}
                <div className="muted small">
                  {g.list.slice(0, 4).map((a, i) => (
                    <React.Fragment key={a.id}>
                      {i > 0 && ", "}
                      <button className="link-plain" onClick={() => openEntity(a.id)}>
                        {a.name}
                      </button>
                    </React.Fragment>
                  ))}
                  {g.list.length > 4 ? "…" : ""}
                  {g.hosted ? ` · ${g.hosted} application(s) portée(s)` : ""}
                </div>
              </td>
              <td className="num">{g.list.length + g.hosted}</td>
              <td className="num">{g.critical || "—"}</td>
              <td className="num">{g.cost ? euro(g.cost) : "—"}</td>
              <td className="num">{g.cost ? `${g.share} %` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 8 && (
        <Btn small kind="ghost" onClick={() => setAll(!all)}>
          {all ? "Réduire" : `Voir les ${rows.length} éditeurs`}
        </Btn>
      )}
    </Card>
  );
}
