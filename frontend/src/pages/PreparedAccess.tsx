import React, { useEffect, useState } from "react";
import { EXPECT_TEXT } from "../model/guidance";
import { useStore } from "../model/store";
import { ROLE_LABEL, api } from "../api";
import { mergeScopes, presetOf, scopesText, type Scopes } from "../model/scopes";
import { Badge, Btn, Icon, fmtDate } from "../ui/kit";
import { OrgSelect } from "./admin/AccessEditor";

// =====================================================================
// Accès préparés : l'administrateur fixe à l'avance, par adresse e-mail,
// le rôle et les périmètres d'une personne. À sa première connexion
// (Microsoft ou AD), son compte les reprend, figés. Si elle s'est déjà
// connectée, son compte est mis à jour tout de suite.
// =====================================================================

type Invite = { id: number; email: string; display_name?: string; role: string; scopes: Scopes; note?: string; org_unit?: string; created_by?: string; created_at: string; used_at?: string; used_by_name?: string; pending?: boolean; requested_by?: string };
type Form = { id?: number; emails: string; display_name: string; role: string; scopes: Scopes; note: string; org_unit: string };

const parseEmails = (s: string) => [...new Set(s.split(/[\s,;]+/).map((x) => x.trim().toLowerCase().replace(/^<|>$/g, "")).filter(Boolean))];
const valid = (e: string) => /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{2,20}$/.test(e);

export default function PreparedAccess({
  roles,
  ScopeEditor,
  onApplied,
  openSignal,
}: {
  roles: [string, string][];
  ScopeEditor: (p: { value: Scopes; onChange: (s: Scopes) => void }) => React.ReactElement;
  onApplied: () => void;
  openSignal: number;
}) {
  const notify = useStore((s) => s.notify);
  const db = useStore((s) => s.db);
  const orgName = (id: string) => db.entities[id]?.name || "";
  const [rows, setRows] = useState<Invite[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const [showUsed, setShowUsed] = useState(false);
  const load = () => api.get("/api/admin/invites").then(setRows).catch((e) => notify(e.message, "err"));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (openSignal) setForm({ emails: "", display_name: "", role: "declarant", scopes: { solutions: "write" }, note: "", org_unit: "" });
  }, [openSignal]);

  // Les demandes des référents pour leurs collègues (point 110) en premier
  const pending = rows.filter((r) => !r.used_at).sort((a, b) => Number(!!b.pending) - Number(!!a.pending));
  const used = rows.filter((r) => r.used_at);
  const list = form ? parseEmails(form.emails) : [];
  const bad = list.filter((e) => !valid(e));

  const save = async () => {
    if (!form) return;
    if (!list.length) return notify("Indiquez au moins une adresse e-mail", "err");
    try {
      const r = await api.post("/api/admin/invites", { emails: list, display_name: list.length === 1 ? form.display_name : undefined, role: form.role, scopes: form.scopes, note: form.note, org_unit: form.org_unit });
      const parts = [
        r.prepared.length && `${r.prepared.length} accès préparé(s)`,
        r.applied.length && `${r.applied.length} compte(s) déjà connecté(s) mis à jour`,
        r.invalid.length && `${r.invalid.length} adresse(s) invalide(s) : ${r.invalid.slice(0, 3).join(", ")}`,
        r.refused.length && `${r.refused.length} refusé(s) (votre compte ou un administrateur)`,
      ].filter(Boolean);
      notify(parts.join(" · ") || "Rien à faire", r.invalid.length || r.refused.length ? "warn" : undefined);
      setForm(null);
      load();
      if (r.applied.length) onApplied();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };
  const remove = async (i: Invite) => {
    if (armed !== i.id) return setArmed(i.id);
    setArmed(null);
    try {
      await api.del(`/api/admin/invites/${i.id}`);
      notify("Accès préparé retiré (journalisé)");
      load();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };
  /** Prévenir les personnes (point 24) : texte prêt à envoyer, par la messagerie ou à copier */
  const body = `Bonjour,\n\nVotre accès à DynMapSI, la cartographie du SI de Dyneff, est prêt.\n\nOuvrez ${location.origin} et cliquez sur « Se connecter avec Microsoft », avec votre compte Dyneff habituel.\n\n${EXPECT_TEXT}\n\nBonne journée,\nLa DSI`;
  const copy = () => navigator.clipboard?.writeText(body).then(() => notify("Message d'invitation copié"), () => notify("Copie impossible", "warn"));
  const mail = (targets: Invite[]) => {
    location.href = `mailto:?bcc=${encodeURIComponent(targets.map((t) => t.email).join(";"))}&subject=${encodeURIComponent("Votre accès à DynMapSI")}&body=${encodeURIComponent(body)}`;
  };
  const roleText = (i: Invite) => (i.role === "declarant" ? `${ROLE_LABEL.declarant} · ${presetOf(i.scopes)?.label || scopesText(mergeScopes({ solutions: "write" }, i.scopes))}` : ROLE_LABEL[i.role] || i.role);

  return (
    <div className="prep">
      {form && (
        <div className="new-account">
          <div className="group-t">{form.id ? "Modifier l'accès préparé" : "Préparer l'accès avant la première connexion"}</div>
          <p className="muted small">
            À sa première connexion avec Microsoft (ou l'AD), la personne reçoit ce rôle et ces accès, figés. Si elle s'est déjà connectée, son compte est mis à jour tout de suite.
          </p>
          <div className="form-grid">
            <label className="span2">
              <span className="lbl">Adresse(s) e-mail Microsoft * <span className="muted small">— une ou plusieurs, séparées par des retours à la ligne, des virgules ou des points-virgules</span></span>
              <textarea autoFocus rows={list.length > 1 ? 4 : 2} value={form.emails} disabled={!!form.id} onChange={(e) => setForm({ ...form, emails: e.target.value })} placeholder={"prenom.nom@dyneff.fr\nautre.personne@dyneff.fr"} />
              <span className="muted small">
                {list.length} adresse(s){bad.length ? ` · ${bad.length} invalide(s) : ${bad.slice(0, 3).join(", ")}` : ""}. Utilisez l'adresse de connexion Microsoft de la personne (celle de son compte Dyneff).
              </span>
            </label>
            <label>
              <span className="lbl">Nom affiché</span>
              <input value={form.display_name} disabled={list.length > 1} placeholder={list.length > 1 ? "Repris de Microsoft" : "Prénom Nom"} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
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
            <label>
              <span className="lbl">Rattachement</span>
              <OrgSelect value={form.org_unit} onChange={(v) => setForm({ ...form, org_unit: v })} />
            </label>
            <label>
              <span className="lbl">Note (pour la DSI)</span>
              <input value={form.note} placeholder="ex. Référent Finance, arrive le 5 janvier" onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </label>
          </div>
          {form.role === "declarant" && (
            <div className="mt-s">
              <div className="group-t">Ce que ce déclarant pourra faire</div>
              <ScopeEditor value={form.scopes} onChange={(scopes) => setForm({ ...form, scopes })} />
            </div>
          )}
          <div className="row gap-s mt-s">
            <Btn kind="primary" icon="Check" onClick={save} disabled={!list.length || bad.length === list.length}>
              {list.length > 1 ? `Préparer ${list.length} accès` : "Préparer l'accès"}
            </Btn>
            <Btn onClick={() => setForm(null)}>Annuler</Btn>
          </div>
        </div>
      )}

      {(pending.length > 0 || used.length > 0) && (
        <div className="mt-s">
          <div className="row gap-s">
            <div className="group-t grow" style={{ margin: 0 }}>
              Accès préparés, en attente de première connexion <Badge>{pending.length}</Badge>
            </div>
            {pending.length > 0 && (
              <Btn small kind="ghost" icon="Mail" onClick={() => mail(pending)} title="Ouvre votre messagerie avec les adresses en copie cachée et un texte prêt à envoyer">
                Prévenir les {pending.length} personne(s)
              </Btn>
            )}
            <Btn small kind="ghost" icon="Copy" onClick={copy} title="Pour l'envoyer par Teams ou un autre canal">
              Copier le message
            </Btn>
            {used.length > 0 && (
              <Btn small kind="ghost" onClick={() => setShowUsed(!showUsed)}>
                {showUsed ? "Masquer" : "Voir"} les {used.length} utilisé(s) ces 30 jours
              </Btn>
            )}
          </div>
          {pending.length > 0 && (
            <table className="tbl compact mt-s">
              <thead>
                <tr>
                  <th>Personne</th>
                  <th>Rôle et accès</th>
                  <th>Préparé</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {pending.map((i) => (
                  <tr key={i.id}>
                    <td>
                      {i.pending && <Badge color="#d97706">À valider</Badge>} <b>{i.display_name || i.email}</b>
                      {i.display_name && <div className="muted small">{i.email}</div>}
                      {i.note && <div className="muted small">{i.note}</div>}
                    </td>
                    <td className="small">
                      {roleText(i)}
                      {i.org_unit && <div className="muted">{orgName(i.org_unit)}</div>}
                    </td>
                    <td className="muted small">
                      {fmtDate(i.created_at)} par {i.created_by}
                    </td>
                    <td className="num" style={{ whiteSpace: "nowrap" }}>
                      {i.pending && (
                        <button className="btn btn-sm btn-primary" title="Valider la demande : la personne pourra se connecter" onClick={() => api.post(`/api/admin/invites/${i.id}/approve`).then(() => (notify("Demande validée : la personne peut se connecter"), load()), (e: any) => notify(e.message, "err"))}>
                          Valider
                        </button>
                      )}
                      <button className="icon-btn sm" title="Modifier" onClick={() => setForm({ id: i.id, emails: i.email, display_name: i.display_name || "", role: i.role, scopes: i.scopes?.solutions ? i.scopes : { solutions: "write", ...(i.scopes || {}) }, note: i.note || "", org_unit: i.org_unit || "" })}>
                        <Icon name="Pencil" size={13} />
                      </button>
                      <button className="icon-btn sm" title="Prévenir par e-mail" onClick={() => mail([i])}>
                        <Icon name="Mail" size={13} />
                      </button>
                      <button className={`btn btn-sm ${armed === i.id ? "btn-danger" : "btn-ghost"}`} onClick={() => remove(i)}>
                        {armed === i.id ? "Confirmer" : "Retirer"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {showUsed && (
            <ul className="muted small mt-s">
              {used.map((i) => (
                <li key={i.id}>
                  {i.email} : {roleText(i)} · connecté(e) le {fmtDate(i.used_at)}
                  {i.used_by_name ? ` (${i.used_by_name})` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
