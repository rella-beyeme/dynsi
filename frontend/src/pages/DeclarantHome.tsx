import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { completeness, directionOf, essentials, solutionDirections } from "../model/solution";
import { BulkDeclare } from "../ui/BulkDeclare";
import { directions } from "../model/usage";
import { Badge, Bar, Btn, Card, EntityLink, Icon, Stat, fmtDate, openEntity } from "../ui/kit";
import { go } from "../ui/nav";
import { QuestionItem } from "./Referential";
import { SCOPE_DEFS, has, type ScopeKey } from "../model/scopes";
import type { Page } from "../ui/nav";

/** Pages ouvertes par chaque périmètre */
const SCOPE_PAGES: Partial<Record<ScopeKey, [Page, string, string][]>> = {
  flux: [["referentiel", "Bases de données", "Database"]],
  usages: [["usages", "Qui utilise quoi ?", "Grid3x3"]],
  cartographie: [
    ["carto", "Cartographie", "Network"],
    ["direction", "Carte de ma direction", "LayoutGrid"],
  ],
  studio: [["studio", "Studio de schémas", "PenTool"]],
  couts: [["couts", "Coûts & dépendances", "Coins"]],
  conformite: [["conformite", "Conformité NIS 2", "ShieldCheck"]],
  risques: [["risques", "Risques", "ShieldAlert"]],
  fournisseurs: [["fournisseurs", "Fournisseurs", "Handshake"]],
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
  // Direction de rattachement fixée par l'administrateur, sinon celle choisie ici
  const myUnit = useStore((s) => s.me?.org_unit);
  const myDir = myUnit ? directionOf(db, myUnit)?.id : undefined;
  const [dir, setDirState] = useState(myDir || readDir() || guess);
  const [bulk, setBulk] = useState(false);
  // Échéance de la collecte (point 12), réglée dans Paramètres
  const deadline: string | undefined = db.settings?.collect?.deadline || undefined;
  const daysLeft = deadline ? Math.ceil((new Date(deadline + "T23:59:59").getTime() - Date.now()) / 86400000) : undefined;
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
  // L'essentiel (point 23) : identifier la solution, son coût, une solution de rechange
  const scored = ofDir.map((a) => ({ a, es: essentials(a.f, a.name), c: completeness(a.f, { declarant: true }) })).sort((x, y) => x.es.missing.length - y.es.missing.length || x.c.score - y.c.score).reverse();
  const toComplete = scored.filter((x) => !x.es.ok);
  const avg = scored.length ? Math.round((100 * scored.filter((x) => x.es.ok).length) / scored.length) : 0;
  const first = meName.split(/[\s(]/)[0];
  // Revue périodique (point 34) : outils de la direction pas confirmés depuis le début de la revue
  const reviewSince = db.settings?.collect?.reviewSince || undefined;
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const toReview = reviewSince && dir ? ofDir.filter((a) => !a.f.allCompany && !((a.f.usageConfirmed || {})[dir] >= reviewSince)) : [];
  const confirm = (a: Entity, still: boolean) => {
    const today = new Date().toISOString().slice(0, 10);
    const f: Record<string, any> = { ...a.f, usageConfirmed: { ...(a.f.usageConfirmed || {}), [dir]: today } };
    if (!still) {
      // « Plus utilisé » : la direction et ses départements sortent des utilisateurs ; la DSI relit
      const inDir = (id: string) => id === dir || directionOf(db, id)?.id === dir;
      f.userServices = (f.userServices || []).filter((x: string) => !inDir(x));
      if (f.ownerService && inDir(f.ownerService)) f.noLongerUsedBy = [...new Set([...(f.noLongerUsedBy || []), dir])];
    }
    upsert({ ...a, f }, { silent: true });
    notify(still ? `${a.name} : toujours utilisé, merci` : `${a.name} : retiré des outils de votre direction (la DSI est prévenue)`);
  };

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
          <Btn icon="ListPlus" onClick={() => setBulk(true)}>
            Déclarer en liste
          </Btn>
          <Btn kind="primary" icon="Plus" onClick={() => (window as any).__create("application", {})}>
            Déclarer un outil
          </Btn>
        </div>
      </div>
      {bulk && <BulkDeclare onClose={() => setBulk(false)} />}

      {deadline && daysLeft !== undefined && (
        <div className={`callout ${daysLeft <= 7 ? "warn" : ""} mb`}>
          <Icon name="CalendarClock" />
          <div>
            {daysLeft >= 0 ? (
              <>
                <b>Collecte jusqu'au {new Date(deadline + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}</b> : encore {daysLeft} jour{daysLeft > 1 ? "s" : ""}.
              </>
            ) : (
              <b>La collecte s'est terminée le {new Date(deadline + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}.</b>
            )}{" "}
            Pour chaque outil, la DSI attend surtout trois choses : qui l'utilise, combien il coûte, et s'il existe une solution de rechange.
          </div>
        </div>
      )}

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
                    <Btn key={p + l} small icon={icon} onClick={() => go(p, p === "referentiel" ? { type: "data" } : {})}>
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
            <select value={dir} disabled={!!myDir} title={myDir ? "Fixée par l'administrateur" : undefined} onChange={(e) => setDir(e.target.value)}>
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
                  Outils de la direction {dirEnt.name} avec l'essentiel renseigné : <b>{avg} %</b>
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
        <Stat label="Fiches à compléter" value={dir ? toComplete.length : "—"} sub="il manque l'essentiel" icon="ListChecks" tone={toComplete.length ? "#d97706" : undefined} />
        <Stat label="Mes déclarations en attente" value={mineDeclared.filter((a) => a.f.validation === "À valider").length} sub="validées ensuite par la DSI" icon="Send" />
        <Stat label="Questions de la DSI" value={questions.length} sub={questions.length ? "à vous de répondre" : "aucune pour l'instant"} icon="MessageCircleQuestion" tone={questions.length ? "#7c3aed" : undefined} />
      </div>

      {toReview.length > 0 && (
        <Card title={<>Vos outils sont-ils toujours utilisés ? <Badge color="#0e7490">{toReview.length}</Badge></>} className="mb">
          <p className="muted small">La DSI vérifie chaque année ce que chaque direction utilise encore. Un clic par outil suffit.</p>
          <ul className="alerts">
            {toReview.slice(0, 15).map((a) => (
              <li key={a.id}>
                <Icon name="RefreshCw" style={{ color: "#0e7490" }} />
                <button className="link-plain grow" style={{ textAlign: "left" }} onClick={() => openEntity(a.id)}>
                  <b>{a.name}</b>
                </button>
                <Btn small icon="Check" onClick={() => confirm(a, true)}>
                  Toujours utilisé
                </Btn>
                <Btn small kind="ghost" onClick={() => confirm(a, false)}>
                  Plus utilisé
                </Btn>
              </li>
            ))}
          </ul>
        </Card>
      )}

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
            <p className="muted small">{ofDir.length ? "L'essentiel est renseigné pour tous les outils de votre direction. Pensez aux outils qui manquent encore, y compris les fichiers Excel." : "Aucun outil n'est encore rattaché à votre direction : déclarez ceux que vous utilisez."}</p>
          ) : (
            <ul className="alerts">
              {toComplete.slice(0, 10).map(({ a, es }) => (
                <li key={a.id}>
                  <Icon name="ListChecks" style={{ color: es.missing.length >= 2 ? "#EF3125" : "#d97706" }} />
                  <div className="grow">
                    <button className="link-plain" onClick={() => openEntity(a.id)}>
                      <b>{a.name}</b>
                    </button>
                    <div className="muted small">il manque : {es.missing.join(", ")}</div>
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
