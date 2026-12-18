import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { completeness, directionOf, essentials, solutionDirections, solutionInUnit } from "../model/solution";
import { DEMO, api } from "../api";
import { itScopeOf } from "../model/collect";
import { DIR_KEY, readDir } from "../model/myDirection";
import { BulkDeclare } from "../ui/BulkDeclare";
import { directions } from "../model/usage";
import { Badge, Bar, Btn, Card, EntityLink, Icon, Stat, fmtDate, openEntity } from "../ui/kit";
import { go } from "../ui/nav";
import { QuestionItem } from "./Referential";

// =====================================================================
// Tableau de bord du déclarant : ce que la DSI attend de lui pendant la
// collecte, les fiches de sa direction à compléter, ses déclarations et
// les questions de la DSI. Rien de la cartographie ni du pilotage.
// =====================================================================

export default function DeclarantHome() {
  const db = useStore((s) => s.db);
  const me = useStore((s) => s.username)();
  const meName = useStore((s) => s.me?.display_name) || db.currentUser || "";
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
  // Point 112 : un objectif (ex. 24 décembre) et une date limite (ex. 31 décembre)
  const limit: string | undefined = db.settings?.collect?.deadline || undefined;
  const target: string | undefined = db.settings?.collect?.target || undefined;
  const left = (d?: string) => (d ? Math.ceil((new Date(d + "T23:59:59").getTime() - Date.now()) / 86400000) : undefined);
  const aimTarget = !!target && (left(target) ?? -1) >= 0;
  const deadline = aimTarget ? target : limit || target;
  const daysLeft = left(deadline);
  const dayMonth = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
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
  // L'essentiel (point 87) : qui l'utilise, son coût, sa dépendance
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
          <p className="muted">La DSI recense tous les outils utilisés chez Dyneff : logiciels, applications en ligne, fichiers Excel indispensables, équipements. Vous connaissez ceux de votre direction.</p>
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
                {aimTarget ? (
                  <>
                    <b>Objectif le {dayMonth(target!)}</b>
                    {limit && limit !== target ? <>, au plus tard le {dayMonth(limit)}</> : null}
                  </>
                ) : (
                  <b>Collecte jusqu'au {dayMonth(deadline!)}</b>
                )}{" "}
                : encore {daysLeft} jour{daysLeft > 1 ? "s" : ""}.
              </>
            ) : (
              <b>La collecte s'est terminée le {dayMonth(deadline!)}.</b>
            )}{" "}
          </div>
        </div>
      )}

      <CommonTools />

      {/* « Mes accès » retiré le 17 décembre : seul l'administrateur voit à quoi chacun a accès. */}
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
      {dir && <QuickCheck dir={dir} />}
      <InviteColleague />
    </div>
  );
}

/** « Commande de fioul en ligne (site à identifier) » → nom + étiquette « nom exact à préciser » */
const TBD = /\s*\((?:outil|site|logiciel|application)?\s*à identifier\)\s*$/i;
const NO_KEY = (dir: string) => `dynmapsi.quickcheck.non.${dir}`;
const readNo = (dir: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(NO_KEY(dir)) || "[]");
  } catch {
    return [];
  }
};

/**
 * Point 109 : les outils déjà déclarés par d'autres directions. Une question,
 * Oui ou Non par outil (maquette validée le 18 décembre). Oui ajoute la direction
 * à « Qui l'utilise » (annulable) ; Non masque l'outil sur ce navigateur.
 */
function QuickCheck({ dir }: { dir: string }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const [more, setMore] = useState(false);
  const [showNo, setShowNo] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [no, setNoState] = useState<string[]>(() => readNo(dir));
  const setNo = (v: string[]) => {
    setNoState(v);
    try {
      localStorage.setItem(NO_KEY(dir), JSON.stringify(v));
    } catch {}
  };
  const items = useMemo(
    () =>
      byType(db, "application")
        // Les outils de l'IT (Active Directory, Microsoft 365…) sont l'affaire de la DSI (point 94)
        .filter((a) => a.f.status !== "Décommissionnée" && !a.f.allCompany && itScopeOf(a) !== "Outil IT (DSI)" && (added.includes(a.id) || !solutionInUnit(db, a, dir)))
        .map((a) => ({ a, dirs: solutionDirections(db, a).filter((d) => d !== dir) }))
        .filter((x) => x.dirs.length > 0)
        .sort((x, y) => y.dirs.length - x.dirs.length || x.a.name.localeCompare(y.a.name, "fr")),
    [db, dir, added]
  );
  if (!items.length) return null;
  const answered = items.filter((x) => added.includes(x.a.id) || no.includes(x.a.id)).length;
  const hidden = items.filter((x) => no.includes(x.a.id) && !added.includes(x.a.id));
  const open = items.filter((x) => !no.includes(x.a.id) || added.includes(x.a.id));
  const shown = more ? open : open.slice(0, 12);
  const dirName = db.entities[dir]?.name || "Votre direction";
  const yes = (a: Entity) => {
    upsert({ ...a, f: { ...a.f, userServices: [...new Set([...(a.f.userServices || []), dir])] } });
    setAdded([...added, a.id]);
    setNo(no.filter((x) => x !== a.id));
    notify(`${dirName} ajoutée aux utilisateurs de ${a.name.replace(TBD, "")}`);
  };
  const undo = (a: Entity) => {
    const cur = db.entities[a.id] || a;
    upsert({ ...cur, f: { ...cur.f, userServices: (cur.f.userServices || []).filter((x: string) => x !== dir) } });
    setAdded(added.filter((x) => x !== a.id));
  };
  const row = ({ a, dirs }: { a: Entity; dirs: string[] }, isNo = false) => {
    const tbd = TBD.test(a.name);
    const done = added.includes(a.id);
    return (
      <div key={a.id} className={`qc-row${done ? " yes" : ""}${isNo ? " no" : ""}`}>
        <div className="qc-name">
          <button className="link-plain" onClick={() => openEntity(a.id)}>
            {a.name.replace(TBD, "")}
          </button>
          {tbd && <span className="qc-tag">nom exact à préciser</span>}
          <div className="muted small">
            Déjà utilisé par : {dirs.map((d) => db.entities[d]?.name).filter(Boolean).slice(0, 3).join(", ")}
            {dirs.length > 3 ? "…" : ""}
          </div>
        </div>
        {done ? (
          <div className="qc-act">
            <span className="qc-ok">
              <Icon name="Check" /> Ajoutée à « Qui l'utilise »
            </span>
            <button className="link-plain small" onClick={() => undo(a)}>
              Annuler
            </button>
          </div>
        ) : isNo ? (
          <div className="qc-act">
            <span className="muted small">Vous avez répondu Non</span>
            <Btn small onClick={() => yes(a)}>
              En fait, oui
            </Btn>
          </div>
        ) : (
          <div className="qc-act">
            <span className="muted small qc-ask">Votre direction l'utilise ?</span>
            <Btn small onClick={() => yes(a)}>
              Oui
            </Btn>
            <Btn small onClick={() => setNo([...no, a.id])}>
              Non
            </Btn>
          </div>
        )}
      </div>
    );
  };
  return (
    <section className="card mt qc">
      <header className="qc-h">
        <div>
          <h3>Ces outils, votre direction les utilise-t-elle ?</h3>
          <p>
            D'autres directions les ont déjà déclarés. Si vous vous en servez, même pour consulter, répondez <b>Oui</b>.
          </p>
        </div>
        <div className="qc-count">
          <span>
            {answered} réponse{answered > 1 ? "s" : ""} sur {items.length}
          </span>
          <i>
            <i style={{ width: `${(answered / items.length) * 100}%` }} />
          </i>
        </div>
      </header>
      {shown.map((x) => row(x))}
      {open.length > shown.length && (
        <div className="qc-foot">
          <button className="link-plain" onClick={() => setMore(true)}>
            Voir les {open.length - shown.length} autres
          </button>
        </div>
      )}
      {showNo && hidden.map((x) => row(x, true))}
      {hidden.length > 0 && (
        <div className="qc-foot">
          {hidden.length} outil{hidden.length > 1 ? "s" : ""} répondu{hidden.length > 1 ? "s" : ""} « Non » {showNo ? "" : hidden.length > 1 ? "sont masqués" : "est masqué"}
          {" · "}
          <button className="link-plain" onClick={() => setShowNo(!showNo)}>
            {showNo ? "Masquer" : "Afficher"}
          </button>
        </div>
      )}
    </section>
  );
}

/** Point 94 : les outils communs, déjà recensés par la DSI pour tout le monde */
function CommonTools() {
  const db = useStore((s) => s.db);
  const common = useMemo(() => byType(db, "application").filter((a) => a.f.allCompany && a.f.status !== "Décommissionnée").sort((a, b) => a.name.localeCompare(b.name, "fr")), [db]);
  if (!common.length) return null;
  return (
    <div className="callout mb">
      <Icon name="CircleCheck" />
      <div>
        <b>Inutile de déclarer les outils communs : la DSI s'en charge.</b> Déjà recensés pour tous :{" "}
        {common.slice(0, 15).map((a, i) => (
          <React.Fragment key={a.id}>
            {i > 0 && ", "}
            <EntityLink e={a} />
          </React.Fragment>
        ))}
        {common.length > 15 ? "…" : "."} Commencez par les outils critiques et propres à votre métier.
      </div>
    </div>
  );
}

/** Point 110 : le référent demande un accès pour un collègue ; un administrateur valide */
function InviteColleague() {
  const notify = useStore((s) => s.notify);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      if (!DEMO) await api.post("/api/colleague-access", { name, email });
      notify("Demande envoyée : la DSI valide, puis votre collègue se connecte avec son compte Microsoft");
      setName("");
      setEmail("");
    } catch (e: any) {
      notify(e.message, "err");
    }
    setBusy(false);
  };
  return (
    <Card title="Faire participer un collègue" className="mt">
      <p className="muted small">Un collègue de votre direction peut déclarer avec vous. Indiquez son nom et son adresse : la DSI valide la demande, puis il se connecte avec son compte Microsoft.</p>
      <div className="row gap-s wrap">
        <input aria-label="Nom du collègue" placeholder="Prénom Nom" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="E-mail du collègue" type="email" placeholder="prenom.nom@dyneff.fr" value={email} onChange={(e) => setEmail(e.target.value)} className="grow" />
        <Btn kind="primary" icon="UserPlus" disabled={busy || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email.trim())} onClick={send}>
          Demander l'accès
        </Btn>
      </div>
    </Card>
  );
}
