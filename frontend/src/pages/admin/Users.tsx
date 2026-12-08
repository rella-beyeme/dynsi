import React, { useEffect, useMemo, useState } from "react";
import { useStore } from "../../model/store";
import { ROLE_LABEL, api } from "../../api";
import { mergeScopes, presetOf, PRESETS, scopesText, type Scopes } from "../../model/scopes";
import { Badge, Btn, Icon, Modal } from "../../ui/kit";
import { AccessEditor, OrgSelect, PageRights, type AdminUser } from "./AccessEditor";
import { directionOf } from "../../model/solution";

// =====================================================================
// Utilisateurs (point 16, maquette 1) : un tableau de quatre colonnes, des
// filtres, un bandeau quand des demandes attendent ; « Modifier » ouvre la
// fenêtre d'accès. Comptes locaux (prestataires, secours) créés ici.
// Demandes d'accès (maquette 2) : une carte par personne, accès proposé
// d'après sa demande, Accepter ou Refuser.
// =====================================================================

const SOURCE: Record<string, string> = { local: "mot de passe DynMapSI", entra: "Microsoft", ad: "Active Directory", dev: "démo" };
const ago = (d?: string) => {
  if (!d) return "jamais connecté";
  const t = new Date(d);
  const days = Math.floor((Date.now() - t.getTime()) / 864e5);
  const time = t.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return days <= 0 ? `aujourd'hui, ${time}` : days === 1 ? `hier, ${time}` : t.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};
const initials = (s: string) =>
  s
    .split(/[\s.@-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0]!.toUpperCase())
    .join("");

/** Ce qu'une personne peut faire, en une phrase */
export function canDoText(u: AdminUser): { chip: string; text: string } {
  if (u.role !== "declarant") return { chip: ROLE_LABEL[u.role as keyof typeof ROLE_LABEL] || u.role, text: { guest: "Rien : en attente d'un accès", business: "Cartographie et pilotage en lecture", editor: "Tout le référentiel, coûts compris", admin: "Tout, et les comptes non administrateurs", superadmin: "Tout, y compris les administrateurs" }[u.role] || "" };
  const s = mergeScopes({ solutions: "write" }, u.scopes, u.scopes_groups);
  const p = presetOf(u.scopes || {});
  return { chip: `Déclarant · ${p?.label || "sur mesure"}`, text: scopesText(s) };
}

export function useAdminUsers(enabled = true) {
  const notify = useStore((s) => s.notify);
  const [rows, setRows] = useState<AdminUser[]>([]);
  const load = () => (enabled ? api.get("/api/admin/users").then(setRows).catch((e) => notify(e.message, "err")) : undefined);
  useEffect(() => {
    load();
  }, [enabled]);
  return { rows, load };
}

export function UsersPage({ users, reload, onRequests }: { users: AdminUser[]; reload: () => void; onRequests: () => void }) {
  const db = useStore((s) => s.db);
  const me = useStore((s) => s.me);
  const [edit, setEdit] = useState<AdminUser | null>(null);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [dir, setDir] = useState("");
  const [state, setState] = useState("actifs");
  const [local, setLocal] = useState(false);
  const guests = users.filter((u) => u.role === "guest" && u.active);
  const nq = q.trim().toLowerCase();
  const shown = users.filter(
    (u) =>
      (!nq || `${u.display_name} ${u.username} ${u.email}`.toLowerCase().includes(nq)) &&
      (!role || u.role === role) &&
      (!dir || (u.org_unit && (u.org_unit === dir || directionOf(db, u.org_unit)?.id === dir))) &&
      (state === "tous" || (state === "actifs" ? u.active : !u.active))
  );
  const stats = {
    actifs: users.filter((u) => u.active).length,
    declarants: users.filter((u) => u.active && u.role === "declarant").length,
    dsi: users.filter((u) => u.active && ["editor", "admin", "superadmin"].includes(u.role)).length,
  };
  const orgName = (id?: string) => {
    const e = id ? db.entities[id] : undefined;
    if (!e) return <span className="muted">—</span>;
    const d = directionOf(db, id);
    return d && d.id !== e.id ? `${d.name} › ${e.name}` : e.name;
  };
  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Utilisateurs</h2>
          <p className="muted">Qui peut se connecter à DynMapSI, et ce que chacun peut faire.</p>
        </div>
        <Btn icon="KeyRound" title="Compte avec mot de passe DynMapSI, sans Microsoft (prestataire, compte de secours)" onClick={() => setLocal(true)}>
          Compte local
        </Btn>
      </div>
      {guests.length > 0 && (
        <button className="callout warn as-link" onClick={onRequests}>
          <Icon name="UserRoundPlus" />
          <span className="grow">
            <b>
              {guests.length} personne{guests.length > 1 ? "s attendent" : " attend"} un accès
            </b>{" "}
            depuis sa première connexion. Elles ne voient rien tant que vous n'avez pas répondu.
          </span>
          <b>Traiter les demandes →</b>
        </button>
      )}
      <div className="stats">
        <div className="stat-s">
          <span>Actifs</span>
          <b>{stats.actifs}</b>
        </div>
        <div className="stat-s">
          <span>Déclarants</span>
          <b>{stats.declarants}</b>
        </div>
        <div className="stat-s">
          <span>DSI et administrateurs</span>
          <b>{stats.dsi}</b>
        </div>
        <div className="stat-s">
          <span>En attente</span>
          <b>{guests.length}</b>
        </div>
      </div>
      <div className="card pad-0">
        <div className="toolbar pad-s">
          <input placeholder="Rechercher une personne…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 220px" }} />
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Rôle : tous</option>
            {Object.entries(ROLE_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <OrgSelect value={dir} onChange={setDir} placeholder="Direction : toutes" />
          <select value={state} onChange={(e) => setState(e.target.value)}>
            <option value="actifs">Actifs</option>
            <option value="inactifs">Désactivés</option>
            <option value="tous">Tous</option>
          </select>
        </div>
        <table className="tbl">
          <thead>
            <tr>
              <th>Personne</th>
              <th>Ce qu'elle peut faire</th>
              <th>Direction / département</th>
              <th style={{ whiteSpace: "nowrap" }}>Dernière connexion</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => {
              const c = canDoText(u);
              return (
                <tr key={u.id} className="clickable" onClick={() => setEdit(u)} style={u.active ? undefined : { opacity: 0.55 }}>
                  <td>
                    <div className="row gap-s">
                      <span className="avatar">{initials(u.display_name || u.username)}</span>
                      <div>
                        <b>{u.display_name || u.username}</b>
                        {u.auth_source === "local" && <Badge color="#64748b">compte local</Badge>}
                        {u.id === me?.id && <Badge color="#0e7490">vous</Badge>}
                        <div className="muted small">
                          {u.email || u.username} · {SOURCE[u.auth_source] || u.auth_source}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <Badge color={u.role === "guest" ? "#b45309" : u.role === "declarant" ? "#5925DC" : ["admin", "superadmin"].includes(u.role) ? "#B42318" : "#0e7490"}>{c.chip}</Badge>
                    <div className="muted small mt-xs">{c.text}</div>
                  </td>
                  <td>{orgName(u.org_unit)}</td>
                  <td className="muted small" style={{ whiteSpace: "nowrap" }}>
                    {ago(u.last_login_at)}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Btn small onClick={() => setEdit(u)}>
                      Modifier
                    </Btn>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small pad-s">
          {shown.length} sur {users.length} · un rôle donné ici est figé : une connexion Microsoft ne le change pas.
        </p>
      </div>
      {edit && <AccessEditor u={edit} onClose={() => setEdit(null)} onSaved={reload} />}
      {local && <LocalAccount onClose={() => setLocal(false)} onDone={reload} />}
    </div>
  );
}

/** Compte local : mot de passe provisoire affiché une seule fois */
function LocalAccount({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const me = useStore((s) => s.me);
  const notify = useStore((s) => s.notify);
  const isSuper = me?.role === "superadmin";
  const roles = Object.entries(ROLE_LABEL).filter(([k]) => k !== "guest" && (isSuper || !["admin", "superadmin"].includes(k)));
  const [f, setF] = useState({ email: "", display_name: "", role: "declarant", is_test: false, scopes: { solutions: "write" } as Scopes, org_unit: "" });
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const create = async () => {
    try {
      const r = await api.post("/api/admin/users/local", f);
      if (f.org_unit) await api.patch(`/api/admin/users/${r.id}`, { org_unit: f.org_unit }).catch(() => undefined);
      setSecret({ email: r.username, password: r.temporary_password });
      onDone();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };
  return (
    <Modal title="Compte local (mot de passe DynMapSI)" onClose={onClose} wide footer={secret ? <Btn onClick={onClose}>Fermer</Btn> : <><Btn onClick={onClose}>Annuler</Btn><Btn kind="primary" icon="Check" disabled={!f.email.trim()} onClick={create}>Créer et afficher le mot de passe provisoire</Btn></>}>
      {secret ? (
        <div className="callout ok secret-box">
          <Icon name="KeyRound" />
          <div className="grow">
            <b>Mot de passe provisoire</b> — affiché une seule fois, à transmettre de façon sûre (pas dans le même message que l'adresse). Il devra le changer à la première connexion.
            <div className="secret-line">
              <span className="muted small">{secret.email}</span>
              <code>{secret.password}</code>
              <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(secret.password).then(() => notify("Copié"), () => notify("Copie impossible : sélectionnez le texte", "warn"))}>
                <Icon name="Copy" size={13} /> Copier
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="stack">
          <p className="muted small">Pour un prestataire sans compte Microsoft, ou en secours si Microsoft est indisponible.</p>
          <div className="form-grid">
            <label>
              <span className="lbl">E-mail *</span>
              <input autoFocus type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="prenom.nom@dyneff.fr" />
            </label>
            <label>
              <span className="lbl">Nom affiché</span>
              <input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} placeholder="Prénom Nom" />
            </label>
            <label>
              <span className="lbl">Rôle</span>
              <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
                {roles.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="lbl">Rattachement</span>
              <OrgSelect value={f.org_unit} onChange={(v) => setF({ ...f, org_unit: v })} />
            </label>
          </div>
          {f.role === "declarant" && <PageRights value={f.scopes} onChange={(scopes) => setF({ ...f, scopes })} />}
          <label className="row gap-s small">
            <input type="checkbox" checked={f.is_test} onChange={(e) => setF({ ...f, is_test: e.target.checked })} /> Compte de test (repérable et désactivable en bloc)
          </label>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------
// Demandes d'accès
// ---------------------------------------------------------------------
const NEED_FR: Record<string, string> = { declarer: "déclarer les outils de sa direction", consulter: "consulter la cartographie", infra: "équipe infrastructure", dev: "équipe développement", support: "support, arrivées", autre: "autre besoin" };
/** Besoin exprimé → accès proposé (règle affichée sous les cartes) */
const PROPOSE: Record<string, { role: string; preset?: string }> = {
  declarer: { role: "declarant", preset: "referent" },
  infra: { role: "declarant", preset: "infra" },
  dev: { role: "declarant", preset: "dev" },
  support: { role: "declarant", preset: "support" },
  consulter: { role: "business" },
};
const norm = (s: string) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

type Choice = { key: string; org: string };
const CHOICES = [...PRESETS.map((p) => ({ key: `declarant:${p.key}`, label: `Déclarant · ${p.label}` })), { key: "business", label: ROLE_LABEL.business }, { key: "editor", label: ROLE_LABEL.editor }];

export function RequestsPage({ users, reload }: { users: AdminUser[]; reload: () => void }) {
  const db = useStore((s) => s.db);
  const notify = useStore((s) => s.notify);
  const guests = users.filter((u) => u.role === "guest" && u.active);
  const units = useMemo(() => Object.values(db.entities).filter((e) => e.type === "actor" && ["Direction", "Département", "Équipe"].includes(e.f.kind) && !e.f.archived), [db]);
  const guessOrg = (txt?: string) => {
    const n = norm(txt || "");
    if (!n) return "";
    const hit = units.find((u) => norm(u.name) === n) || units.find((u) => n.includes(norm(u.name)) || norm(u.name).includes(n));
    return hit?.id || "";
  };
  const proposal = (u: AdminUser): Choice => {
    const p = PROPOSE[u.access_request?.need];
    return { key: p ? (p.role === "declarant" ? `declarant:${p.preset}` : p.role) : "", org: guessOrg(u.access_request?.direction) };
  };
  const [choice, setChoice] = useState<Record<number, Choice>>({});
  const cur = (u: AdminUser) => choice[u.id] || proposal(u);
  const accept = async (u: AdminUser, c: Choice) => {
    const [role, preset] = c.key.split(":");
    await api.patch(`/api/admin/users/${u.id}`, { role, scopes: role === "declarant" ? PRESETS.find((p) => p.key === preset)?.scopes || {} : {}, org_unit: c.org, role_locked: true });
  };
  const run = async (fn: () => Promise<void>, ok: string) => {
    try {
      await fn();
      notify(ok);
      reload();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };
  const ready = guests.filter((u) => cur(u).key);
  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Demandes d'accès</h2>
          <p className="muted">Ces personnes se sont connectées avec Microsoft mais n'ont encore accès à rien. DynMapSI propose un accès d'après leur demande : vérifiez-le, puis acceptez.</p>
        </div>
        {ready.length > 1 && (
          <Btn icon="CheckCheck" onClick={() => run(async () => { for (const u of ready) await accept(u, cur(u)); }, `${ready.length} accès donnés`)}>
            Tout accepter tel que proposé ({ready.length})
          </Btn>
        )}
      </div>
      {!guests.length && (
        <div className="card">
          <p className="muted">Aucune demande en attente. Une personne qui se connecte pour la première fois sans accès préparé apparaîtra ici.</p>
        </div>
      )}
      {guests.map((u) => {
        const c = cur(u);
        const r = u.access_request || {};
        const [role, preset] = c.key.split(":");
        const scopes = role === "declarant" ? PRESETS.find((p) => p.key === preset)?.scopes || {} : {};
        return (
          <div key={u.id} className={`req-card ${c.key ? "" : "unsure"}`}>
            <div className="req-who">
              <span className="avatar avatar-lg">{initials(u.display_name || u.username)}</span>
              <div>
                <b>{u.display_name || u.username}</b> <span className="muted small">· connecté {ago(u.last_login_at)}</span>
                <div className="muted small">{u.email || u.username}</div>
                {r.need ? (
                  <div className="mt-xs small">
                    Demande : <b>{NEED_FR[r.need] || r.need}</b>
                    {r.direction ? ` · ${r.direction}` : ""}
                  </div>
                ) : (
                  <div className="mt-xs small">
                    <Badge color="#b45309">Besoin non précisé</Badge> choisissez un accès, ou demandez-lui ce qu'il veut faire.
                  </div>
                )}
                {r.note && <div className="req-note">« {r.note} »</div>}
              </div>
            </div>
            <div className="req-pick">
              <label>
                <span className="lbl">{c.key && !choice[u.id] ? "Accès proposé" : "Accès"}</span>
                <select value={c.key} onChange={(e) => setChoice({ ...choice, [u.id]: { ...c, key: e.target.value } })}>
                  <option value="">Choisir un accès…</option>
                  {CHOICES.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="lbl">Rattachement</span>
                <OrgSelect value={c.org} onChange={(v) => setChoice({ ...choice, [u.id]: { ...c, org: v } })} placeholder="Choisir…" />
              </label>
              <div className="muted small span2">{c.key ? (role === "declarant" ? `Il pourra : ${scopesText(mergeScopes({ solutions: "write" }, scopes))}.` : role === "business" ? "Il consultera la cartographie et le pilotage." : "Il modifiera tout le référentiel.") : ""}</div>
              {!r.need && u.email && (
                <a className="small span2" href={`mailto:${u.email}?subject=${encodeURIComponent("Votre accès à DynMapSI")}&body=${encodeURIComponent("Bonjour,\n\nVous vous êtes connecté à DynMapSI. Pour vous donner le bon accès, pouvez-vous me dire ce que vous souhaitez y faire ?\n\nMerci,\nLa DSI")}`}>
                  Lui écrire par e-mail
                </a>
              )}
            </div>
            <div className="req-actions">
              <Btn onClick={() => run(() => api.patch(`/api/admin/users/${u.id}`, { active: false }), "Demande refusée : compte désactivé (journalisé)")}>Refuser</Btn>
              <Btn kind="primary" disabled={!c.key} onClick={() => run(() => accept(u, c), `Accès donné à ${u.display_name || u.username}`)}>
                Accepter
              </Btn>
            </div>
          </div>
        );
      })}
      <div className="card small">
        <b>Comment l'accès est proposé</b>
        <ul className="plain muted mt-xs">
          <li>« Déclarer les outils de ma direction » → Déclarant · Référent métier</li>
          <li>« Équipe infrastructure », « développement », « support » → le modèle du même nom</li>
          <li>« Consulter la cartographie » → Contributeur métier</li>
          <li>Le rattachement est deviné d'après la direction indiquée ; vérifiez-le.</li>
        </ul>
      </div>
    </div>
  );
}
