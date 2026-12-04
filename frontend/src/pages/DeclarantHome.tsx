import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { completeness, solutionDirections } from "../model/solution";
import { directions } from "../model/usage";
import { Badge, Bar, Btn, Card, EntityLink, Icon, Stat, fmtDate, openEntity } from "../ui/kit";
import { go } from "../ui/nav";
import { QuestionItem } from "./Referential";
import { SCOPE_DEFS, has, type ScopeKey } from "../model/scopes";
import type { Page } from "../ui/nav";

/** Pages ouvertes par chaque périmètre */
const SCOPE_PAGES: Partial<Record<ScopeKey, [Page, string, string][]>> = {
  cartographie: [
    ["carto", "Cartographie", "Network"],
    ["usages", "Qui utilise quoi ?", "Grid3x3"],
    ["studio", "Studio de schémas", "PenTool"],
  ],
  flux: [["referentiel", "Flux et données", "ArrowLeftRight"]],
  infra: [["capacite", "Capacité des serveurs", "Server"]],
  parc: [["parc", "Parc & PRA", "Laptop"]],
  arrivees: [["arrivees", "Arrivées", "UserPlus"]],
};

// =====================================================================
// Tableau de bord du déclarant : ce que la DSI attend de lui pendant la
// collecte, les fiches de sa direction à compléter, ses déclarations et
// les questions de la DSI. Rien de la cartographie ni du pilotage.
// =====================================================================

const DIR_KEY = "dynmapsi.maDirection";
const readDir = () => {
  try {
    return localStorage.getItem(DIR_KEY) || "";
  } catch {
    return "";
  }
};

export default function DeclarantHome() {
  const db = useStore((s) => s.db);
  const me = useStore((s) => s.username)();
  const meName = useStore((s) => s.me?.display_name) || db.currentUser || "";
  const scopes = useStore((s) => s.scopes)();
  const extra = SCOPE_DEFS.filter((d) => d.key !== "solutions" && has(scopes, d.key));
  const dirs = useMemo(() => directions(db), [db]);
  const apps = byType(db, "application").filter((a) => a.f.status !== "Décommissionnée");
  const mineDeclared = apps.filter((a) => a.f.declaredBy === me);
  const mineReviewed = apps.filter((a) => a.f.reviewBy === me && a.f.review);
  const questions = apps.filter((a) => a.f.review === "Question" && a.f.reviewBy === me);

  // Direction : celle choisie, sinon celle des fiches qu'il a déjà déclarées
  const guess = useMemo(() => {
    for (const a of [...mineDeclared, ...mineReviewed]) {
      const d = solutionDirections(db, a)[0];
      if (d) return d;
    }
    return "";
  }, [db, mineDeclared.length, mineReviewed.length]);
  const [dir, setDirState] = useState(readDir() || guess);
  const setDir = (v: string) => {
    setDirState(v);
    try {
      localStorage.setItem(DIR_KEY, v);
    } catch {
      /* stockage indisponible : le choix vaut pour la session */
    }
  };
  const dirEnt = dir ? db.entities[dir] : undefined;
  const ofDir = dir ? apps.filter((a) => solutionDirections(db, a).includes(dir)) : [];
  const scored = ofDir.map((a) => ({ a, c: completeness(a.f, { declarant: true }) })).sort((x, y) => x.c.score - y.c.score);
  const toComplete = scored.filter((x) => x.c.score < 70);
  const avg = scored.length ? Math.round(scored.reduce((s, x) => s + x.c.score, 0) / scored.length) : 0;
  const first = meName.split(/[\s(]/)[0];

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Bonjour{first ? ` ${first}` : ""}</h1>
          <p className="muted">
            La DSI recense tous les outils utilisés chez Dyneff : logiciels, applications en ligne, fichiers Excel indispensables, équipements. Vous connaissez ceux de votre direction : complétez leurs fiches et ajoutez ceux qui manquent. « Je ne sais pas » est une réponse acceptée : la DSI complétera.
          </p>
        </div>
        <div className="row gap-s">
          <Btn icon="Library" onClick={() => go("referentiel", dir ? { type: "application", dir } : { type: "application" })}>
            Voir le référentiel
          </Btn>
          <Btn kind="primary" icon="Plus" onClick={() => (window as any).__create("application", dir ? { ownerService: dir } : {})}>
            Déclarer un outil
          </Btn>
        </div>
      </div>

      {extra.length > 0 && (
        <Card title="Mes accès" className="mb">
          <div className="decl-access">
            {extra.map((d) => (
              <div key={d.key}>
                <div className="row gap-s">
                  <b>{d.label}</b>
                  <Badge color={scopes[d.key] === "write" ? "#018752" : "#64748b"}>{scopes[d.key] === "write" ? "ajout et modification" : "consultation"}</Badge>
                </div>
                <span className="small muted">{scopes[d.key] === "write" ? d.write : d.read}</span>
                <div className="row gap-s wrap">
                  {(SCOPE_PAGES[d.key] || []).map(([p, l, icon]) => (
                    <Btn key={p + l} small icon={icon} onClick={() => go(p, p === "referentiel" ? { type: "flow" } : {})}>
                      {l}
                    </Btn>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="mb">
        <div className="row gap-m wrap">
          <label className="decl-dir">
            Ma direction
            <select value={dir} onChange={(e) => setDir(e.target.value)}>
              <option value="">Choisissez votre direction…</option>
              {dirs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          {dirEnt ? (
            <div className="grow">
              <div className="row between small">
                <span>
                  Fiches de la {dirEnt.name} complètes à <b>{avg} %</b>
                </span>
                <span className="muted">{ofDir.length} outil(s)</span>
              </div>
              <Bar value={avg} color={avg >= 70 ? "#018752" : "#d97706"} height={8} />
            </div>
          ) : (
            <p className="muted small grow">Choisissez votre direction pour voir ses outils et ce qu'il reste à compléter.</p>
          )}
        </div>
      </Card>

      <div className="stats">
        <Stat label="Outils de ma direction" value={dir ? ofDir.length : "—"} sub="propriétaire ou utilisatrice" icon="AppWindow" tone="#0f172a" onClick={() => dir && go("referentiel", { type: "application", dir })} />
        <Stat label="Fiches à compléter" value={dir ? toComplete.length : "—"} sub="complètes à moins de 70 %" icon="ListChecks" tone={toComplete.length ? "#d97706" : undefined} />
        <Stat label="Mes déclarations en attente" value={mineDeclared.filter((a) => a.f.validation === "À valider").length} sub="validées ensuite par la DSI" icon="Send" />
        <Stat label="Questions de la DSI" value={questions.length} sub={questions.length ? "à vous de répondre" : "aucune pour l'instant"} icon="MessageCircleQuestion" tone={questions.length ? "#7c3aed" : undefined} />
      </div>

      {questions.length > 0 && (
        <Card title={<>Questions de la DSI <Badge color="#7c3aed">{questions.length}</Badge></>} className="mb">
          <ul className="alerts">
            {questions.map((e) => (
              <QuestionItem key={e.id} e={e} />
            ))}
          </ul>
        </Card>
      )}

      <div className="grid-2">
        <Card title="À compléter en priorité">
          {!dir ? (
            <p className="muted small">Choisissez d'abord votre direction.</p>
          ) : toComplete.length === 0 ? (
            <p className="muted small">{ofDir.length ? "Toutes les fiches de votre direction sont bien remplies. Pensez aux outils qui manquent encore, y compris les fichiers Excel." : "Aucun outil n'est encore rattaché à votre direction : déclarez ceux que vous utilisez."}</p>
          ) : (
            <ul className="alerts">
              {toComplete.slice(0, 10).map(({ a, c }) => (
                <li key={a.id}>
                  <Icon name="ListChecks" style={{ color: c.score < 40 ? "#EF3125" : "#d97706" }} />
                  <div className="grow">
                    <button className="link-plain" onClick={() => openEntity(a.id)}>
                      <b>{a.name}</b>
                    </button>
                    <div className="muted small">
                      complète à {c.score} % · manque : {c.missing.slice(0, 3).join(", ")}
                      {c.missing.length > 3 ? "…" : ""}
                    </div>
                  </div>
                  <button className="btn btn-sm" onClick={() => (window as any).__complete(a.id)}>
                    Compléter
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Mes déclarations et modifications">
          {mineDeclared.length + mineReviewed.length === 0 ? (
            <p className="muted small">Vous n'avez encore rien déclaré ni modifié.</p>
          ) : (
            <ul className="alerts">
              {[...new Map([...mineDeclared, ...mineReviewed].map((a) => [a.id, a])).values()].map((a: Entity) => (
                <li key={a.id}>
                  <Icon name={a.f.validation === "À valider" ? "Hourglass" : a.f.review ? "Eye" : "CircleCheck"} style={{ color: a.f.validation === "À valider" ? "#b45309" : a.f.review ? "#0e7490" : "#018752" }} />
                  <div className="grow">
                    <EntityLink e={a} />
                    <div className="muted small">
                      {a.f.validation === "À valider" ? "déclaration en attente de validation" : a.f.review === "Question" ? "la DSI vous a posé une question" : a.f.review ? `modification du ${fmtDate(a.f.reviewAt)} en relecture par la DSI` : "validée"}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Bien remplir une fiche, en quatre points" className="mt-m">
        <div className="decl-tips">
          <div>
            <Icon name="Shapes" />
            <b>Le type</b>
            <span>Comment l'outil se présente pour vous : installé sur le poste, en ligne chez un fournisseur, développé par Dyneff, fichier Excel… Plusieurs cases sont possibles.</span>
          </div>
          <div>
            <Icon name="Building2" />
            <b>La direction</b>
            <span>Celle qui est responsable de l'outil, puis les services qui l'utilisent.</span>
          </div>
          <div>
            <Icon name="TriangleAlert" />
            <b>La criticité</b>
            <span>Ce qui se passe si l'outil s'arrête demain : l'activité s'arrête, est bloquée, est gênée, ou presque rien.</span>
          </div>
          <div>
            <Icon name="CircleHelp" />
            <b>Le « ? »</b>
            <span>Chaque champ a son aide. En cas de doute, laissez vide ou choisissez « Je ne sais pas » : la DSI vous recontactera.</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
