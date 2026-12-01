import React, { useEffect, useState } from "react";
import { byType, useStore } from "../model/store";
import type { VendorAnswer } from "../model/types";
import { VENDOR_QUESTIONS } from "../model/schema";
import { Badge, Bar, Btn, Card, Crit, EntityLink, Icon, fmtDate, openEntity } from "../ui/kit";
import { vendorScore } from "./Dashboard";

const scoreColor = (s?: number) => (s === undefined ? "#94a3b8" : s >= 80 ? "#018752" : s >= 60 ? "#d97706" : "#EF3125");

export default function Vendors() {
  const db = useStore((s) => s.db);
  const save = useStore((s) => s.saveVendorAnswers);
  const notify = useStore((s) => s.notify);
  const vendors = byType(db, "vendor");
  const [sel, setSel] = useState(() => [...vendors].filter((x) => vendorScore(db, x.id) !== undefined).sort((a, b) => vendorScore(db, a.id)! - vendorScore(db, b.id)!)[0]?.id || vendors[0]?.id);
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
      <div className="grid-vendor">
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
          <Card
            title={
              <span className="row gap-s">
                {v.name} <Badge color={scoreColor(draftScore)}>{draftScore !== undefined ? `${draftScore} %` : "non évalué"}</Badge>
              </span>
            }
            actions={
              <>
                <Btn small icon="PanelRightOpen" onClick={() => openEntity(v.id)}>
                  Fiche
                </Btn>
                <Btn small icon="Send" onClick={sendQuestionnaire}>
                  Envoyer le questionnaire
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
              <div className="row gap-s">
                <Btn kind="primary" icon="Check" onClick={() => (save(v.id, answers), notify("Évaluation enregistrée"))}>
                  Enregistrer l'évaluation
                </Btn>
              </div>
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
          </Card>
        )}
      </div>
    </div>
  );
}
