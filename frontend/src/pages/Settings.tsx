import React, { useState } from "react";
import { useStore } from "../model/store";
import type { EntityType, FieldDef, FieldType } from "../model/types";
import { FIELDS, TYPES } from "../model/schema";
import { Badge, Btn, Card, Icon, fmtDate } from "../ui/kit";
import { DEMO, ROLE_LABEL, api } from "../api";
import { useEffect } from "react";
import { PRESETS, SCOPE_DEFS, mergeScopes, presetOf, scopesText, type Level, type ScopeKey, type Scopes } from "../model/scopes";
import CatalogEditor from "./CatalogEditor";
import PreparedAccess from "./PreparedAccess";

const FT: { v: FieldType; l: string }[] = [
  { v: "text", l: "Texte" },
  { v: "textarea", l: "Texte long" },
  { v: "number", l: "Nombre" },
  { v: "date", l: "Date" },
  { v: "bool", l: "Oui / Non" },
  { v: "select", l: "Liste de choix" },
  { v: "url", l: "Lien" },
];

export default function Settings() {
  const db = useStore((s) => s.db);
  const setCF = useStore((s) => s.setCustomFields);
  const setUser = useStore((s) => s.setUser);
  const reset = useStore((s) => s.reset);
  const importDB = useStore((s) => s.importDB);
  const notify = useStore((s) => s.notify);
  const [type, setType] = useState<EntityType>("application");
  const [label, setLabel] = useState("");
  const [ft, setFt] = useState<FieldType>("text");
  const [opts, setOpts] = useState("");
  const [group, setGroup] = useState("Personnalisé");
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
  const custom = db.customFields[type] || [];
  const me = useStore((s) => s.me);
  const isAdmin = DEMO || me?.role === "admin" || me?.role === "superadmin";

  const addField = () => {
    if (!label.trim()) return;
    const key = "cf_" + label.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if ([...FIELDS[type], ...custom].some((f) => f.key === key)) return notify("Un champ porte déjà ce nom", "err");
    const f: FieldDef = { key, label: label.trim(), type: ft, group, options: ft === "select" ? opts.split(/[;,\n]/).map((s) => s.trim()).filter(Boolean) : undefined };
    setCF(type, [...custom, f]);
    setLabel("");
    setOpts("");
    notify(`Champ « ${f.label} » ajouté au modèle ${TYPES[type].label}`);
  };

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Paramètres</h1>
          <p className="muted">Modèle de données, utilisateurs et sauvegarde.</p>
        </div>
      </div>
      {/* Utilisateurs et droits en pleine largeur, en premier : c'est là qu'on donne les accès */}
      {!DEMO && isAdmin && (
        <div className="mb">
          <UsersAdmin />
        </div>
      )}
      <div className="mb">
        <CatalogEditor isAdmin={isAdmin} />
      </div>
      <div className="grid-2">
        <Card title="Champs personnalisés">
          <p className="muted small">Ajoutez vos propres attributs sans développement : ils apparaissent dans les fiches, les formulaires, l'import et l'export.</p>
          <div className="row wrap gap-s">
            {(Object.keys(TYPES) as EntityType[]).map((t) => (
              <button key={t} className={`chip ${type === t ? "on" : ""}`} onClick={() => setType(t)}>
                {TYPES[t].label} {(db.customFields[t] || []).length > 0 && <b>· {(db.customFields[t] || []).length}</b>}
              </button>
            ))}
          </div>
          <ul className="linklist mt-m">
            {FIELDS[type].map((f) => (
              <li key={f.key} className="muted">
                <Icon name="Lock" size={12} /> {f.label} <span className="small">({FT.find((x) => x.v === f.type)?.l || f.type})</span>
              </li>
            ))}
            {custom.map((f) => (
              <li key={f.key}>
                <Icon name="SlidersHorizontal" size={12} /> <b>{f.label}</b> <Badge>{FT.find((x) => x.v === f.type)?.l}</Badge> <span className="muted small">{f.group}</span>
                <span className="grow" />
                <button className="icon-btn sm" onClick={() => setCF(type, custom.filter((x) => x.key !== f.key))}>
                  <Icon name="Trash2" size={13} />
                </button>
              </li>
            ))}
          </ul>
          <div className="form-grid mt-m">
            <label>
              Libellé
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="ex. Coût annuel" />
            </label>
            <label>
              Type
              <select value={ft} onChange={(e) => setFt(e.target.value as FieldType)}>
                {FT.map((x) => (
                  <option key={x.v} value={x.v}>
                    {x.l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Onglet
              <input value={group} onChange={(e) => setGroup(e.target.value)} />
            </label>
            {ft === "select" && (
              <label className="span3">
                Valeurs (séparées par « ; »)
                <input value={opts} onChange={(e) => setOpts(e.target.value)} />
              </label>
            )}
          </div>
          <Btn kind="primary" icon="Plus" onClick={addField} className="mt-s" disabled={!isAdmin} title={isAdmin ? undefined : "Réservé aux administrateurs"}>
            Ajouter le champ
          </Btn>
        </Card>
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
    </div>
  );
}

/** Périmètres d'un déclarant : modèle d'un clic, puis réglage fin périmètre par périmètre. */
function ScopeEditor({ value, onChange, fromGroups }: { value: Scopes; onChange: (s: Scopes) => void; fromGroups?: Scopes }) {
  const preset = presetOf(value);
  const set = (k: ScopeKey, v: string) => {
    const next = { ...value };
    if (v) next[k] = v as Level;
    else delete next[k];
    onChange(next);
  };
  return (
    <div className="scope-ed">
      <div className="row gap-s wrap">
        <span className="small muted">Modèle :</span>
        {PRESETS.map((p) => (
          <button key={p.key} type="button" className={`btn btn-sm ${preset?.key === p.key ? "btn-primary" : ""}`} onClick={() => onChange({ ...p.scopes })}>
            {p.label}
          </button>
        ))}
        {!preset && <Badge color="#64748b">sur mesure</Badge>}
      </div>
      <table className="tbl compact mt-s">
        <tbody>
          {SCOPE_DEFS.map((d) => {
            const fixed = d.key === "solutions";
            const cur = fixed ? "write" : value[d.key] || "";
            const grp = fromGroups?.[d.key];
            return (
              <tr key={d.key}>
                <td style={{ width: 170 }}>
                  <b>{d.label}</b>
                </td>
                <td style={{ width: 300 }}>
                  <div className="seg">
                    {[
                      ["", "Aucun accès"],
                      ["read", "Consulter"],
                      ["write", "Ajouter et modifier"],
                    ].map(([v, l]) => (
                      <button key={v} type="button" disabled={fixed} className={cur === v ? "on" : ""} onClick={() => set(d.key, v)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </td>
                <td className="small muted">
                  {cur === "write" ? d.write : cur === "read" ? d.read : fixed ? d.write : "—"}
                  {grp && <div style={{ color: "#0e7490" }}>Donné aussi par son groupe : {grp === "write" ? "ajouter et modifier" : "consulter"}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">
        Les modifications d'un déclarant sur les solutions sont relues par la DSI. Celles des autres périmètres s'appliquent directement ; toutes passent au journal. Les coûts et les contrats restent réservés à la DSI.
      </p>
    </div>
  );
}

function UsersAdmin() {
  const me = useStore((s) => s.me);
  const notify = useStore((s) => s.notify);
  const [rows, setRows] = useState<any[]>([]);
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState<{ email: string; display_name: string; role: string; is_test: boolean; scopes: Scopes } | null>(null);
  const [editScopes, setEditScopes] = useState<{ id: number; scopes: Scopes } | null>(null);
  const [secret, setSecret] = useState<{ who: string; email: string; password: string } | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const [prepSignal, setPrepSignal] = useState(0);
  const isSuper = me?.role === "superadmin";
  // Un administrateur ne gère que les comptes non administrateurs
  const manageable = (role: string) => isSuper || !["admin", "superadmin"].includes(role);
  const roles = Object.entries(ROLE_LABEL).filter(([k]) => manageable(k));
  const load = () => api.get("/api/admin/users").then(setRows).catch((e) => notify(e.message, "err"));
  useEffect(() => {
    load();
  }, []);
  const update = async (u: any, patch: any) => {
    try {
      await api.patch(`/api/admin/users/${u.id}`, patch);
      notify("Droits mis à jour (journalisé)");
      load();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };
  const create = async () => {
    if (!form) return;
    try {
      const r = await api.post("/api/admin/users/local", form);
      setSecret({ who: r.display_name, email: r.username, password: r.temporary_password });
      setForm(null);
      load();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };
  const reset = async (u: any) => {
    if (armed !== u.id) return setArmed(u.id);
    setArmed(null);
    try {
      const r = await api.post(`/api/admin/users/${u.id}/reset-password`);
      setSecret({ who: u.display_name || u.username, email: u.username, password: r.temporary_password });
      load();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };
  const nq = filter.trim().toLowerCase();
  // Les invités (connectés sans accès) en tête : c'est à eux qu'il faut donner un rôle
  const shown = rows
    .filter((u) => !nq || `${u.display_name} ${u.username}`.toLowerCase().includes(nq))
    .sort((a, b) => Number(b.role === "guest" && b.active) - Number(a.role === "guest" && a.active));
  const guests = rows.filter((u) => u.role === "guest" && u.active);
  const NEED_FR: Record<string, string> = { declarer: "déclarer les outils de sa direction", consulter: "consulter la cartographie", infra: "équipe infrastructure", dev: "équipe développement", support: "support, arrivées", autre: "autre besoin" };
  const SOURCE: Record<string, string> = { local: "Compte DynMapSI", entra: "Microsoft Entra ID", ad: "Active Directory", dev: "Démo" };
  return (
    <Card
      title="Utilisateurs & droits"
      actions={
        <span className="row gap-s">
          <button className="btn btn-sm" title="Compte avec mot de passe DynMapSI, sans Microsoft (prestataire, compte de secours)" onClick={() => (setForm({ email: "", display_name: "", role: "declarant", is_test: false, scopes: { solutions: "write" } }), setSecret(null))}>
            <Icon name="KeyRound" size={14} /> Compte local
          </button>
          <button className="btn btn-sm btn-primary" title="Fixer le rôle et les accès d'une personne avant sa première connexion Microsoft" onClick={() => (setForm(null), setPrepSignal((n) => n + 1))}>
            <Icon name="UserPlus" size={14} /> Préparer un accès
          </button>
        </span>
      }
    >
      <p className="muted small">
        <b>Préparer un accès</b> : par adresse e-mail, avant que la personne se connecte. À sa première connexion Microsoft, elle reçoit ce rôle et ces accès.
        <b> Sans préparation</b>, une personne qui se connecte est <b>invitée</b> : elle n'a accès à rien et apparaît en tête de liste ; donnez-lui un rôle ici, il reste figé.
        <b> Comptes locaux</b> : e-mail et mot de passe DynMapSI, pour les prestataires ou en secours. Désactiver un compte coupe immédiatement sa session.
        {!isSuper && " Seul un super administrateur gère les comptes administrateurs."}
      </p>

      {secret && (
        <div className="callout ok secret-box">
          <Icon name="KeyRound" />
          <div className="grow">
            <b>Mot de passe provisoire de {secret.who}</b> — affiché une seule fois, à transmettre de façon sûre (pas dans le même message que l'adresse).
            <div className="secret-line">
              <span className="muted small">{secret.email}</span>
              <code>{secret.password}</code>
              <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(secret.password).then(() => notify("Copié"), () => notify("Copie impossible : sélectionnez le texte", "warn"))}>
                <Icon name="Copy" size={13} /> Copier
              </button>
            </div>
            <span className="muted small">Il devra être changé à la première connexion.</span>
          </div>
          <button className="icon-btn sm" aria-label="Fermer" onClick={() => setSecret(null)}>
            <Icon name="X" size={14} />
          </button>
        </div>
      )}

      {form && (
        <div className="new-account">
          <div className="form-grid">
            <label>
              <span className="lbl">E-mail *</span>
              <input autoFocus type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="prenom.nom@dyneff.fr" />
            </label>
            <label>
              <span className="lbl">Nom affiché</span>
              <input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} placeholder="Prénom Nom" />
            </label>
            <label>
              <span className="lbl">Rôle</span>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {roles.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {form.role === "declarant" && (
            <div className="mt-s">
              <div className="group-t">Ce que ce déclarant peut faire</div>
              <ScopeEditor value={form.scopes} onChange={(scopes) => setForm({ ...form, scopes })} />
            </div>
          )}
          <label className="row gap-s small mt-s">
            <input type="checkbox" checked={form.is_test} onChange={(e) => setForm({ ...form, is_test: e.target.checked })} /> Compte de test (repérable et désactivable en bloc)
          </label>
          <div className="row gap-s mt-s">
            <Btn kind="primary" icon="Check" onClick={create} disabled={!form.email.trim()}>
              Créer et afficher le mot de passe provisoire
            </Btn>
            <Btn onClick={() => setForm(null)}>Annuler</Btn>
          </div>
        </div>
      )}

      <PreparedAccess roles={roles.filter(([k]) => k !== "guest")} ScopeEditor={ScopeEditor} onApplied={load} openSignal={prepSignal} />

      {guests.length > 0 && (
        <div className="callout warn mt-s">
          <Icon name="UserRoundPlus" />
          <div>
            <b>{guests.length} personne(s) connectée(s) attendent un accès.</b> Elles n'ont accès à rien tant que vous ne leur donnez pas de rôle : choisissez-le dans la colonne « Rôle » (en tête de liste). Pour un déclarant, réglez ensuite ses périmètres.
          </div>
        </div>
      )}

      <input className="mt-s" placeholder="Rechercher un utilisateur…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 260 }} />
      <table className="tbl compact mt-s">
        <thead>
          <tr>
            <th>Utilisateur</th>
            <th>Connexion</th>
            <th>Rôle</th>
            <th>Périmètres</th>
            <th>Figé</th>
            <th>Actif</th>
            <th>Dernière connexion</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {shown.map((u) => {
            const self = u.id === me?.id;
            const locked = self || !manageable(u.role);
            return (
              <React.Fragment key={u.id}>
              <tr style={{ opacity: u.active ? 1 : 0.5 }}>
                <td>
                  <b>{u.display_name || u.username}</b> {u.is_test && <Badge color="#7c3aed">test</Badge>} {u.locked && <Badge color="#EF3125">verrouillé</Badge>}{" "}
                  {u.must_change_password && <Badge color="#b45309">mot de passe provisoire</Badge>}
                  <div className="muted small">{u.username}</div>
                  {u.role === "guest" && u.active && (
                    <div className="access-req">
                      En attente d'accès
                      {u.access_request ? ` · demande : ${NEED_FR[u.access_request.need] || u.access_request.need}${u.access_request.direction ? `, ${u.access_request.direction}` : ""}${u.access_request.note ? ` — « ${u.access_request.note} »` : ""}` : " · pas encore de demande précisée"}
                    </div>
                  )}
                </td>
                <td className="small">{SOURCE[u.auth_source] || u.auth_source}</td>
                <td>
                  <select value={u.role} disabled={locked} onChange={(e) => update(u, { role: e.target.value, role_locked: true })} title={locked && !self ? "Réservé au super administrateur" : undefined}>
                    {(locked ? Object.entries(ROLE_LABEL) : roles).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="small" style={{ maxWidth: 260 }}>
                  {u.role === "declarant" ? (
                    <>
                      {presetOf(u.effective_scopes || {})?.label && <Badge color="#0e7490">{presetOf(u.effective_scopes || {})!.label}</Badge>}{" "}
                      <span className="muted">{scopesText(u.effective_scopes || { solutions: "write" })}</span>{" "}
                      {!locked && (
                        <button className="link" onClick={() => setEditScopes(editScopes?.id === u.id ? null : { id: u.id, scopes: mergeScopes({ solutions: "write" }, u.scopes) })}>
                          {editScopes?.id === u.id ? "fermer" : "modifier"}
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="muted">selon le rôle</span>
                  )}
                </td>
                <td>
                  <input type="checkbox" checked={u.role_locked} disabled={locked || u.auth_source === "local"} onChange={(e) => update(u, { role_locked: e.target.checked })} />
                </td>
                <td>
                  <input type="checkbox" checked={u.active} disabled={locked} onChange={(e) => update(u, { active: e.target.checked })} />
                </td>
                <td className="small">{fmtDate(u.last_login_at, true)}</td>
                <td>
                  {u.auth_source === "local" && !locked && (
                    <button className={`btn btn-sm ${armed === u.id ? "btn-danger" : ""}`} onClick={() => reset(u)} onMouseLeave={() => armed === u.id && setArmed(null)}>
                      <Icon name="KeyRound" size={13} /> {armed === u.id ? "Confirmer" : "Nouveau mot de passe"}
                    </button>
                  )}
                </td>
              </tr>
              {editScopes?.id === u.id && (
                <tr className="scope-row">
                  <td colSpan={8}>
                    <ScopeEditor value={editScopes.scopes} fromGroups={u.scopes_groups} onChange={(scopes) => setEditScopes({ id: u.id, scopes })} />
                    <div className="row gap-s mt-s">
                      <Btn kind="primary" icon="Check" onClick={() => (update(u, { scopes: editScopes.scopes }), setEditScopes(null))}>
                        Enregistrer les périmètres de {u.display_name || u.username}
                      </Btn>
                      <Btn onClick={() => setEditScopes(null)}>Annuler</Btn>
                    </div>
                  </td>
                </tr>
              )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </Card>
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
