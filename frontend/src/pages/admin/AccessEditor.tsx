import React, { useMemo, useState } from "react";
import { accessOf } from "../../model/access";
import { useStore } from "../../model/store";
import { ROLE_LABEL, api } from "../../api";
import { PRESETS, SCOPE_DEFS, SCOPE_GROUPS, mergeScopes, presetOf, type Level, type ScopeKey, type Scopes } from "../../model/scopes";
import { orgUnits } from "../../model/usage";
import { navFor } from "../../App";
import { Badge, Btn, Icon, Modal } from "../../ui/kit";

// =====================================================================
// Accès d'une personne (point 16, maquette 3) : rattachement, rôle décrit
// en mots simples, puis pages et droits rangés comme le menu de
// l'application, chaque rubrique dans un déroulant. À droite : « Il verra ».
// =====================================================================

export const ROLE_HELP: Record<string, string> = {
  guest: "Aucun accès. Il voit seulement la page d'attente.",
  business: "Consulte la cartographie et le pilotage, sans les données d'exploitation de la DSI.",
  declarant: "Déclare et complète ce que vous lui ouvrez ci-dessous.",
  editor: "Modifie tout le référentiel, y compris coûts et contrats.",
  admin: "Tout, et gère les comptes non administrateurs.",
  superadmin: "Tout, y compris les comptes administrateurs.",
};
const ROLE_ORDER = ["guest", "business", "declarant", "editor", "admin", "superadmin"];

/** Pages et droits d'un déclarant : modèles d'un clic, puis réglage page par page dans des déroulants. */
export function PageRights({ value, onChange, fromGroups }: { value: Scopes; onChange: (s: Scopes) => void; fromGroups?: Scopes }) {
  const eff = mergeScopes(value.solutions ? {} : { solutions: "write" }, value);
  const preset = presetOf(value);
  const [open, setOpen] = useState<string | null>(SCOPE_GROUPS[0]);
  const set = (k: ScopeKey, v: Level | "") => {
    const n: Scopes = { ...eff };
    if (v) n[k] = v;
    else delete n[k];
    if (k === "solutions" && !v) n.solutions = "read";
    onChange(n);
  };
  const summary = (g: string) => {
    const defs = SCOPE_DEFS.filter((d) => d.group === g);
    const w = defs.filter((d) => eff[d.key] === "write").length;
    const r = defs.filter((d) => eff[d.key] === "read").length;
    return { w, r, n: defs.length - w - r };
  };
  return (
    <div className="rights">
      <div className="row wrap gap-s mb-s">
        {PRESETS.map((p) => (
          <button key={p.key} type="button" className={`chip ${preset?.key === p.key ? "on" : ""}`} onClick={() => onChange({ ...p.scopes })}>
            {p.label}
            {preset?.key === p.key && " ✓"}
          </button>
        ))}
        <span className={`chip ${preset ? "" : "on"}`} style={{ cursor: "default" }}>
          Sur mesure{!preset && " ✓"}
        </span>
      </div>
      <div className="acc">
        <div className="acc-fixed">
          <b>Tableau de bord</b>
          <span>toujours visible · ses chiffres suivent les droits ci-dessous</span>
        </div>
        {SCOPE_GROUPS.map((g) => {
          const s = summary(g);
          const isOpen = open === g;
          return (
            <div key={g} className={`acc-g ${isOpen ? "open" : ""}`}>
              <button type="button" className="acc-h" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g)}>
                <Icon name="ChevronRight" size={15} className="acc-chev" />
                <b>{g}</b>
                <span className="muted small">{SCOPE_DEFS.filter((d) => d.group === g).length} pages</span>
                <span className="grow" />
                {s.w > 0 && <span className="pill-n pm">{s.w} modifie</span>}
                {s.r > 0 && <span className="pill-n pc">{s.r} consulte</span>}
                {s.n > 0 && <span className="pill-n pa">{s.n} aucun</span>}
              </button>
              {isOpen && (
                <div className="acc-b">
                  {SCOPE_DEFS.filter((d) => d.group === g).map((d) => {
                    const cur = eff[d.key] || "";
                    const levels: [Level | "", string][] = d.key === "solutions" ? [["read", "Consulter"], ["write", "Modifier"]] : [["", "Aucun"], ["read", "Consulter"], ...(d.readOnly ? [] : ([["write", "Modifier"]] as [Level, string][]))];
                    return (
                      <div key={d.key} className="acc-row">
                        <div className="grow">
                          <b>{d.label}</b> {d.note && <span className="muted small">· {d.note}</span>}
                          <div className="muted small">{cur === "write" ? d.write : cur === "read" ? d.read : "Ne voit pas cette page"}</div>
                          {fromGroups?.[d.key] && <span className="muted small">Ouvert par son groupe Microsoft ou AD ({fromGroups[d.key] === "write" ? "modification" : "consultation"})</span>}
                        </div>
                        <div className="seg" role="radiogroup" aria-label={d.label}>
                          {levels.map(([v, l]) => (
                            <button key={l} type="button" role="radio" aria-checked={cur === v} className={cur === v ? "on" : ""} onClick={() => set(d.key, v)}>
                              {l}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        <div className="acc-fixed">
          <b>Administrer</b>
          <span>Journal d'audit et Paramètres : réservés aux administrateurs</span>
        </div>
      </div>
    </div>
  );
}

/** Ce que la personne verra dans le menu, pour ce rôle et ces droits */
export function WillSee({ role, scopes }: { role: string; scopes: Scopes }) {
  const eff = role === "declarant" ? mergeScopes(scopes.solutions ? {} : { solutions: "write" }, scopes) : {};
  const st = useStore.getState();
  const acc = accessOf(st.db.settings, role);
  const items = navFor(role as any, eff, st.fleetOn(), acc);
  const ids = new Set(items.map((n) => n.id));
  const all = navFor("superadmin" as any, {}, useStore.getState().fleetOn());
  if (role === "guest") return <p className="small muted">Seulement la page d'attente : « un administrateur va vous donner vos droits ».</p>;
  return (
    <ul className="willsee">
      {all.map((n) => {
        const ok = ids.has(n.id);
        const sc = n.scope as ScopeKey | undefined;
        const lvl = role === "declarant" && sc ? eff[sc] : undefined;
        return (
          <React.Fragment key={n.id}>
            {n.section && <li className="ws-h">{n.section}</li>}
            <li className={ok ? "" : "off"}>
              <Icon name={ok ? "Check" : "X"} size={13} /> {n.label}
              {ok && lvl && <span className="muted small"> · {lvl === "write" ? "modifie" : "lecture"}</span>}
            </li>
          </React.Fragment>
        );
      })}
      {role === "declarant" && <li className="muted small mt-s">Dans les fiches : coûts détaillés et contrats masqués ; coût estimé visible pour les outils de sa direction.</li>}
      {acc && (
        <li className="muted small mt-s">
          Réglé pour tout le rôle dans Paramètres › Rôles et accès{!acc.costs ? " · coûts et contrats masqués" : ""}{!acc.write ? " · lecture seule" : ""}{role === "editor" && !acc.validate ? " · sans validation" : ""}.
        </li>
      )}
    </ul>
  );
}

export type AdminUser = {
  id: number;
  username: string;
  display_name?: string;
  email?: string;
  role: string;
  role_locked?: boolean;
  active: boolean;
  auth_source: string;
  last_login_at?: string;
  scopes?: Scopes;
  scopes_groups?: Scopes;
  org_unit?: string;
  access_request?: any;
};

export function OrgSelect({ value, onChange, placeholder = "Aucun rattachement" }: { value?: string; onChange: (v: string) => void; placeholder?: string }) {
  const db = useStore((s) => s.db);
  const units = useMemo(() => orgUnits(db), [db]);
  return (
    <select value={value || ""} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {units.map((u) => (
        <option key={u.id} value={u.id}>
          {"\u00a0\u00a0\u00a0\u00a0".repeat(u.depth)}
          {u.name}
        </option>
      ))}
    </select>
  );
}

export function AccessEditor({ u, onClose, onSaved }: { u: AdminUser; onClose: () => void; onSaved: () => void }) {
  const me = useStore((s) => s.me);
  const notify = useStore((s) => s.notify);
  const isSuper = me?.role === "superadmin";
  const manageable = (r: string) => isSuper || !["admin", "superadmin"].includes(r);
  const [role, setRole] = useState(u.role);
  const [scopes, setScopes] = useState<Scopes>(u.scopes || { solutions: "write" });
  const [org, setOrg] = useState(u.org_unit || "");
  const [locked, setLocked] = useState(u.role_locked !== false);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string>();
  const self = me?.id === u.id;
  const before = JSON.stringify({ r: u.role, s: u.scopes || {}, o: u.org_unit || "", l: u.role_locked !== false });
  const dirty = before !== JSON.stringify({ r: role, s: scopes, o: org, l: locked });
  const save = async (patch: any) => {
    setBusy(true);
    try {
      await api.patch(`/api/admin/users/${u.id}`, patch);
      notify("Accès mis à jour (journalisé)");
      onSaved();
      onClose();
    } catch (e: any) {
      notify(e.message, "err");
      setBusy(false);
    }
  };
  return (
    <Modal
      wide
      title={
        <span className="row gap-s">
          Accès de {u.display_name || u.username}
          <span className="muted small" style={{ fontWeight: 400 }}>
            {u.email || u.username}
          </span>
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <span className="muted small grow">{self ? "Vous ne pouvez pas modifier vos propres droits." : "Chaque modification est inscrite au journal d'audit."}</span>
          {!self && u.active && manageable(u.role) && (
            <Btn kind="ghost" icon="UserX" disabled={busy} onClick={() => save({ active: false })}>
              Désactiver le compte
            </Btn>
          )}
          {!self && !u.active && manageable(u.role) && (
            <Btn icon="Check" disabled={busy} onClick={() => save({ active: true })}>
              Réactiver le compte
            </Btn>
          )}
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Check" disabled={self || !dirty || busy || !manageable(role)} onClick={() => save({ role, scopes: role === "declarant" ? scopes : {}, org_unit: org, role_locked: locked })}>
            Enregistrer
          </Btn>
        </>
      }
    >
      <div className="access-grid">
        <div className="stack">
          <section>
            <h4 className="step-h">1 · Rattachement</h4>
            <OrgSelect value={org} onChange={setOrg} />
            <p className="muted small">Sert à proposer sa direction dans ses déclarations, et à lui montrer le coût des outils de sa direction.</p>
          </section>
          <section>
            <h4 className="step-h">2 · Rôle</h4>
            <div className="role-cards">
              {ROLE_ORDER.map((r) => (
                <button key={r} type="button" disabled={!manageable(r) || self} className={`role-card ${role === r ? "on" : ""}`} onClick={() => setRole(r)}>
                  <span className="role-dot" />
                  <span>
                    <b>{ROLE_LABEL[r as keyof typeof ROLE_LABEL]}</b>
                    <span className="d">{ROLE_HELP[r]}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
          {role === "declarant" && (
            <section>
              <h4 className="step-h">3 · Pages et droits</h4>
              <PageRights value={scopes} onChange={setScopes} fromGroups={u.scopes_groups} />
            </section>
          )}
        </div>
        <aside className="willsee-box">
          <h4 className="step-h">Il verra</h4>
          <WillSee role={role} scopes={scopes} />
          <label className="row gap-s small mt">
            <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
            <span>Garder ce rôle même si Microsoft ou l'AD en indique un autre (rôle figé)</span>
          </label>
          {u.access_request && (
            <div className="callout small mt">
              <Icon name="Inbox" size={15} />
              <div>
                <b>Sa demande</b> : {u.access_request.need || "non précisée"}
                {u.access_request.direction ? ` · ${u.access_request.direction}` : ""}
                {u.access_request.note ? ` · « ${u.access_request.note} »` : ""}
              </div>
            </div>
          )}
          <p className="muted small mt">
            Source : {u.auth_source === "local" ? "compte DynMapSI" : u.auth_source === "entra" ? "Microsoft" : u.auth_source === "ad" ? "Active Directory" : u.auth_source}
            {u.last_login_at ? ` · dernière connexion ${new Date(u.last_login_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}` : " · jamais connecté"}
          </p>
          {!u.active && <Badge color="#94a3b8">Compte désactivé</Badge>}
          {u.auth_source === "local" && !self && manageable(u.role) && (
            <div className="mt">
              {secret ? (
                <div className="callout ok small">
                  <Icon name="KeyRound" size={15} />
                  <div>
                    Mot de passe provisoire, affiché une seule fois : <code>{secret}</code>
                  </div>
                </div>
              ) : (
                <Btn
                  small
                  icon="KeyRound"
                  onClick={async () => {
                    try {
                      const r = await api.post(`/api/admin/users/${u.id}/reset-password`);
                      setSecret(r.temporary_password);
                    } catch (e: any) {
                      notify(e.message, "err");
                    }
                  }}
                >
                  Nouveau mot de passe provisoire
                </Btn>
              )}
            </div>
          )}
        </aside>
      </div>
    </Modal>
  );
}
