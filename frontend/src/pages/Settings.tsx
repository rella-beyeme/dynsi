import React, { useState } from "react";
import { useStore } from "../model/store";
import { Btn, Card, Icon } from "../ui/kit";
import { DEMO, ROLE_LABEL, api } from "../api";
import { go } from "../ui/nav";
import CatalogEditor from "./CatalogEditor";
import PreparedAccess from "./PreparedAccess";
import { PageRights } from "./admin/AccessEditor";
import { RequestsPage, UsersPage, useAdminUsers } from "./admin/Users";
import { OrgTree } from "./admin/OrgTree";
import { FieldsEditor } from "./admin/FieldsEditor";

// =====================================================================
// Paramètres (point 18, maquettes du 8 décembre) : un menu à gauche par
// thème, une page par rubrique, au lieu d'une longue page empilée.
// =====================================================================

type Section = "utilisateurs" | "demandes" | "prepares" | "organisation" | "champs" | "materiel" | "collecte" | "donnees" | "connexion";
const MENU: { h: string; items: [Section, string][] }[] = [
  { h: "Accès", items: [["utilisateurs", "Utilisateurs"], ["demandes", "Demandes d'accès"], ["prepares", "Accès préparés"]] },
  { h: "Organisation", items: [["organisation", "Directions et départements"]] },
  { h: "Modèle de données", items: [["champs", "Champs des fiches"], ["materiel", "Types de matériel"]] },
  { h: "Données", items: [["collecte", "Collecte"], ["donnees", "Import, export et sauvegarde"]] },
  { h: "Sécurité", items: [["connexion", "Connexion (Microsoft, AD)"]] },
];

export default function Settings({ params = {} }: { params?: Record<string, string> }) {
  const me = useStore((s) => s.me);
  const isAdmin = DEMO || me?.role === "admin" || me?.role === "superadmin";
  const serverAdmin = !DEMO && isAdmin;
  const { rows: users, load } = useAdminUsers(serverAdmin);
  const section: Section = (MENU.flatMap((m) => m.items.map(([k]) => k)) as string[]).includes(params.section) ? (params.section as Section) : serverAdmin ? "utilisateurs" : "champs";
  const set = (k: Section) => go("parametres", { section: k });
  const guests = users.filter((u) => u.role === "guest" && u.active).length;
  const [prep, setPrep] = useState(0);
  const isSuper = me?.role === "superadmin";
  const roles = Object.entries(ROLE_LABEL).filter(([k]) => k !== "guest" && (isSuper || !["admin", "superadmin"].includes(k))) as [string, string][];
  return (
    <div className="page settings">
      <nav className="set-nav" aria-label="Paramètres">
        <div className="set-title">Paramètres</div>
        {MENU.map((m) => {
          const items = m.items.filter(([k]) => serverAdmin || !["utilisateurs", "demandes", "prepares", "connexion"].includes(k));
          if (!items.length) return null;
          return (
            <React.Fragment key={m.h}>
              <div className="set-h3">{m.h}</div>
              {items.map(([k, l]) => (
                <button key={k} className={section === k ? "on" : ""} onClick={() => set(k)}>
                  <span className="grow">{l}</span>
                  {k === "utilisateurs" && users.length > 0 && <span className="muted small">{users.filter((u) => u.active).length}</span>}
                  {k === "demandes" && guests > 0 && <span className="nav-badge">{guests}</span>}
                </button>
              ))}
            </React.Fragment>
          );
        })}
        <div className="set-h3">Journal</div>
        <button onClick={() => go("journal")}>
          <span className="grow">Journal d'audit</span>
          <Icon name="ArrowRight" size={13} />
        </button>
      </nav>
      <main className="set-main">
        {section === "utilisateurs" && serverAdmin && <UsersPage users={users} reload={load} onRequests={() => set("demandes")} />}
        {section === "demandes" && serverAdmin && <RequestsPage users={users} reload={load} />}
        {section === "prepares" && serverAdmin && (
          <div className="stack">
            <div className="set-h">
              <div>
                <h2>Accès préparés</h2>
                <p className="muted">Fixez le rôle, les droits et le rattachement d'une ou plusieurs personnes par adresse e-mail, avant leur première connexion Microsoft. Envoyez-leur ensuite le lien.</p>
              </div>
              <Btn kind="primary" icon="UserPlus" onClick={() => setPrep((n) => n + 1)}>
                Préparer des accès
              </Btn>
            </div>
            <div className="card">
              <PreparedAccess roles={roles} ScopeEditor={PageRights} onApplied={load} openSignal={prep} />
            </div>
          </div>
        )}
        {section === "organisation" && <OrgTree users={users} reload={load} />}
        {section === "champs" && <FieldsEditor />}
        {section === "materiel" && <CatalogEditor isAdmin={isAdmin} />}
        {section === "collecte" && <Collect />}
        {section === "donnees" && <DataSection isAdmin={isAdmin} />}
        {section === "connexion" && (
          <div className="stack">
            <div className="set-h">
              <div>
                <h2>Connexion</h2>
                <p className="muted">Microsoft Entra ID, Active Directory et comptes locaux de secours. Les réglages se font sur le serveur (fichier .env), pas ici.</p>
              </div>
            </div>
            <div className="grid-2">
          <Card title="Intégration cible">
                <ul className="plain small">
                  <li>
                    <b>Back-end</b> : API Node.js/Express, PostgreSQL 16, Docker Compose (même socle que DynProject).
                  </li>
                  <li>
                    <b>Base</b> : journal d'audit et versions de schémas protégés par la base elle-même (aucune modification possible).
                  </li>
                  <li>
                    <b>Connecteurs</b> : tâches planifiées côté serveur (vCenter, Graph/Defender, Darktrace, Talend/n8n, SNMP) qui alimentent la file « Découverte ».
                  </li>
                  <li>
                    <b>Authentification</b> : SSO Entra ID et AD local (LDAPS) ; rôles issus des groupes.
                  </li>
                </ul>
              </Card>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

/** Échéance de la collecte (point 12) et revue périodique des outils (point 34) */
function Collect() {
  const db = useStore((s) => s.db);
  const setCollect = useStore((s) => s.setCollect);
  const notify = useStore((s) => s.notify);
  const [d, setD] = useState(db.settings?.collect?.deadline || "");
  const [r, setR] = useState(db.settings?.collect?.reviewSince || "");
  const save = () => (setCollect({ deadline: d || undefined, reviewSince: r || undefined }), notify("Réglages de la collecte enregistrés"));
  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Collecte et revue</h2>
          <p className="muted">Ce que les déclarants voient sur leur tableau de bord : l'échéance de la collecte, et la revue de leurs outils.</p>
        </div>
      </div>
      <div className="card stack">
        <label className="row gap-s wrap">
          <span className="lbl" style={{ minWidth: 220 }}>Fin de la collecte</span>
          <input type="date" value={d} onChange={(e) => setD(e.target.value)} />
          <span className="muted small">Jours restants et avancement de leur direction.</span>
        </label>
        <label className="row gap-s wrap">
          <span className="lbl" style={{ minWidth: 220 }}>Revue des outils depuis le</span>
          <input type="date" value={r} onChange={(e) => setR(e.target.value)} />
          <span className="muted small">Chaque direction confirme « toujours utilisé » ou « plus utilisé » pour ses outils pas confirmés depuis cette date.</span>
        </label>
        <div>
          <Btn kind="primary" icon="Check" onClick={save}>
            Enregistrer
          </Btn>
          {!r && (
            <Btn kind="ghost" icon="RefreshCw" onClick={() => (setR(new Date().toISOString().slice(0, 10)), notify("Revue préparée à partir d'aujourd'hui : enregistrez pour la lancer"))}>
              Lancer une revue aujourd'hui
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}

function DataSection({ isAdmin }: { isAdmin: boolean }) {
  const db = useStore((s) => s.db);
  const setUser = useStore((s) => s.setUser);
  const reset = useStore((s) => s.reset);
  const importDB = useStore((s) => s.importDB);
  const notify = useStore((s) => s.notify);
  const [armed, setArmed] = useState<null | "starter" | "example">(null);
  const [jsonBox, setJsonBox] = useState<null | "in" | "out">(null);
  const [paste, setPaste] = useState("");
  const loadJson = (text: string) => {
    try {
      const d = JSON.parse(text);
      if (![4, 5].includes(d.version) || !d.entities) throw new Error();
      importDB(d);
      setJsonBox(null);
      setPaste("");
      notify("Données importées");
    } catch {
      notify("Ce n'est pas un export DynMapSI valide", "err");
    }
  };
  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Import, export et sauvegarde</h2>
          <p className="muted">Reprendre un export de la démonstration, ou repartir d'un jeu de données.</p>
        </div>
      </div>
      <div className="stack">
          {DEMO ? (
            <>
          <Card title="Utilisateur courant (démonstration)">
            <p className="muted small">Changez de profil pour tester les droits : administrateur, contributeur (DSI), contributeur métier (couche métier), déclarant (déclare ses solutions, validées ensuite par la DSI). En production, l'identité vient d'Entra ID ou de l'AD.</p>
            <select value={db.currentUser} onChange={(e) => setUser(e.target.value)}>
              {[
                ["Rémi (Méthodes & Process)", "Administrateur"],
                ["Raphaël (Infrastructure)", "Contributeur (DSI)"],
                ["Contributeur Qualité", "Contributeur métier"],
                ["Référent GazElec (déclarant)", "Déclarant"],
              ].map(([u, r]) => (
                <option key={u} value={u}>
                  {u} — {r}
                </option>
              ))}
            </select>
          </Card>
          <Card title="Sauvegarde & échange">
            <p className="muted small">
              En démonstration, les données restent dans ce navigateur. Après l'atelier, exportez-les : l'export se recharge ici, ou dans la version installée (Paramètres → Importer un export de la démo).
            </p>
            <div className="row wrap gap-s">
              <Btn
                icon="Download"
                onClick={() => {
                  try {
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }));
                    a.download = `dynsi-export-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                  } catch {
                    /* téléchargement bloqué : utiliser l'affichage */
                  }
                }}
              >
                Exporter tout (fichier)
              </Btn>
              <Btn icon="Copy" onClick={() => setJsonBox(jsonBox === "out" ? null : "out")}>
                Afficher l'export à copier
              </Btn>
              <label className="btn">
                <Icon name="Upload" /> Importer un fichier
                <input
                  type="file"
                  accept=".json"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    loadJson(await f.text());
                  }}
                />
              </label>
              <Btn icon="ClipboardPaste" onClick={() => setJsonBox(jsonBox === "in" ? null : "in")}>
                Coller un export
              </Btn>
            </div>
            {jsonBox === "out" && (
              <div className="mt-s">
                <p className="muted small">Si le téléchargement est bloqué : cliquez dans le cadre, sélectionnez tout (Ctrl+A), copiez (Ctrl+C) et collez dans un fichier texte.</p>
                <textarea readOnly rows={8} className="json-box" value={JSON.stringify(db)} onFocus={(e) => e.currentTarget.select()} />
              </div>
            )}
            {jsonBox === "in" && (
              <div className="mt-s stack">
                <textarea rows={6} className="json-box" placeholder="Collez ici le contenu d'un export DynMapSI" value={paste} onChange={(e) => setPaste(e.target.value)} />
                <div>
                  <Btn kind="primary" icon="Check" onClick={() => loadJson(paste)} disabled={!paste.trim()}>
                    Charger ces données
                  </Btn>
                </div>
              </div>
            )}
          </Card>
          <Card title="Repartir de zéro">
            <p className="muted small">
              <b>Référentiel de départ</b> : les outils cités par la DSI et les fonctions à outiller, à confirmer en atelier. <b>Exemple complet</b> : un jeu fictif très renseigné, pour montrer toutes les fonctions (coûts, impacts, conformité…).
            </p>
            <div className="row wrap gap-s">
              <Btn kind="danger" icon="RotateCcw" onClick={() => (armed === "starter" ? (reset("starter"), setArmed(null), notify("Référentiel de départ rechargé", "warn")) : setArmed("starter"))}>
                {armed === "starter" ? "Confirmer : tout effacer et recharger" : "Recharger le référentiel de départ"}
              </Btn>
              <Btn icon="Presentation" onClick={() => (armed === "example" ? (reset("example"), setArmed(null), notify("Exemple fictif chargé", "warn")) : setArmed("example"))}>
                {armed === "example" ? "Confirmer : remplacer par l'exemple" : "Charger l'exemple fictif complet"}
              </Btn>
            </div>
          </Card>
            </>
          ) : (
            isAdmin && (
              <ImportExport />
            )
          )}
      </div>
    </div>
  );
}

/** Reprise d'un export de la démonstration (atelier) dans la version installée. */
function ImportExport() {
  const notify = useStore((s) => s.notify);
  const bootstrap = useStore((s) => s.bootstrap);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>();
  const send = async (raw: string) => {
    let d: any;
    try {
      d = JSON.parse(raw);
      if (!d.entities) throw new Error();
    } catch {
      return notify("Ce n'est pas un export DynMapSI valide", "err");
    }
    setBusy(true);
    try {
      const r: any = await api.post("/api/admin/import", { entities: d.entities, relations: d.relations || [] });
      setResult(`${r.created} objets créés, ${r.updated} mis à jour, ${r.skipped} ignorés, ${r.relations} liens ajoutés.${r.errors?.length ? " Erreurs : " + r.errors.join(" ; ") : ""}`);
      setText("");
      await bootstrap();
      notify("Export repris");
    } catch (e: any) {
      notify(e.message || "Import impossible", "err");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Reprendre un export de la démonstration">
      <p className="muted small">
        Pour récupérer ce qui a été saisi dans la démonstration (Paramètres → Exporter) : les objets et les liens sont ajoutés, ou mis à jour s'ils existent déjà. L'opération est inscrite au journal d'audit.
      </p>
      <div className="row gap-s wrap">
        <label className="btn">
          <Icon name="Upload" /> Choisir le fichier exporté
          <input type="file" accept=".json" hidden onChange={async (e) => e.target.files?.[0] && send(await e.target.files[0].text())} />
        </label>
      </div>
      <textarea className="json-box mt-s" rows={4} placeholder="… ou collez ici le contenu de l'export" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row gap-s mt-s">
        <Btn kind="primary" icon="Check" disabled={!text.trim() || busy} onClick={() => send(text)}>
          Reprendre ces données
        </Btn>
      </div>
      {result && <p className="small mt-s">{result}</p>}
    </Card>
  );
}
