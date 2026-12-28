// =====================================================================
// Paramètres › Rôles et accès (maquette validée le 28 décembre).
// L'administrateur coche, pour tous les « Contributeur (DSI) » et tous les
// « Contributeur métier », les pages visibles et quatre droits. Le serveur
// applique la même règle (menu, données envoyées, enregistrements).
// =====================================================================
import React, { useEffect, useMemo, useState } from "react";
import { useStore } from "../../model/store";
import { ACCESS_PAGES, ACCESS_ROLES, accessOf, defaultAccess, type AccessRole, type RoleAccess } from "../../model/access";
import { Btn, Icon } from "../../ui/kit";

const PAGE_LABEL: Record<string, string> = {
  referentiel: "Référentiel SI",
  usages: "Qui utilise quoi ?",
  carto: "Cartographie",
  studio: "Schémas",
  decouverte: "Découverte",
  couts: "Coûts & dépendances",
  conformite: "Conformité NIS 2",
  risques: "Risques",
  fournisseurs: "Fournisseurs",
  capacite: "Capacité des serveurs",
  parc: "Parc & PRA",
  arrivees: "Arrivées",
};
const FLEET = ["parc", "arrivees"];
const same = (a: RoleAccess, b: RoleAccess) => JSON.stringify({ ...a, pages: [...a.pages].sort() }) === JSON.stringify({ ...b, pages: [...b.pages].sort() });

export function RoleAccessSettings() {
  const settings = useStore((s) => s.db.settings);
  const save = useStore((s) => s.setRoleAccess);
  const notify = useStore((s) => s.notify);
  const fleet = useStore((s) => s.fleetOn)();
  const [role, setRole] = useState<AccessRole>("editor");
  const saved = useMemo(() => accessOf(settings, role) || defaultAccess(role), [settings, role]);
  const [draft, setDraft] = useState<RoleAccess>(saved);
  useEffect(() => setDraft(saved), [saved]);
  const custom = !!settings?.roleAccess?.[role];
  const dirty = !same(draft, saved);

  const pages = ACCESS_PAGES[role].filter((p) => fleet || !FLEET.includes(p));
  const togglePage = (p: string) => setDraft((d) => ({ ...d, pages: d.pages.includes(p) ? d.pages.filter((x) => x !== p) : [...d.pages, p] }));
  const setRight = (k: "costs" | "infra" | "write" | "validate", v: boolean) =>
    setDraft((d) => ({ ...d, [k]: v, ...(k === "infra" && !v ? { pages: d.pages.filter((p) => p !== "capacite") } : {}) }));

  const label = ACCESS_ROLES.find((r) => r.role === role)!.label;
  const doSave = () => {
    const next = { ...(settings?.roleAccess || {}), [role]: draft };
    save(next, `${label} : ${draft.pages.map((p) => PAGE_LABEL[p]).join(", ") || "tableau de bord seul"}${draft.costs ? "" : " ; sans coûts ni contrats"}${role === "editor" && !draft.infra ? " ; sans infrastructure" : ""}${draft.write ? "" : " ; lecture seule"}${role === "editor" && !draft.validate ? " ; sans validation" : ""}`);
    notify(`Accès des « ${label} » enregistrés`);
  };
  const reset = () => {
    const next = { ...(settings?.roleAccess || {}) };
    delete next[role];
    save(next, `${label} : retour au réglage d'origine`);
    notify(`« ${label} » : réglage d'origine rétabli`);
  };

  const shown = pages.filter((p) => draft.pages.includes(p));
  const limits = [!draft.costs && "sans les coûts ni les contrats", role === "editor" && !draft.infra && "sans l'infrastructure", !draft.write && "en lecture seule", role === "editor" && !draft.validate && "sans valider les déclarations"].filter(Boolean);

  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Rôles et accès</h2>
          <p className="muted">Choisissez ce que voient et font tous les comptes d'un rôle. La même règle s'applique dans le menu et sur le serveur.</p>
        </div>
      </div>
      <div className="ra">
        <div className="ra-side">
          {ACCESS_ROLES.map((r) => (
            <button key={r.role} type="button" className={`ra-tab ${role === r.role ? "on" : ""}`} aria-pressed={role === r.role} onClick={() => setRole(r.role)}>
              {r.label}
              {settings?.roleAccess?.[r.role] && <span className="muted small"> · réglé</span>}
            </button>
          ))}
          <p className="muted small ra-note">Administrateurs : accès complet, non modifiable.<br />Déclarants : réglés compte par compte, comme aujourd'hui.</p>
        </div>
        <div className="card ra-main">
          <div className="ra-cols">
            <div>
              <div className="group-t">Pages</div>
              <label className="ra-row off">
                <input type="checkbox" checked disabled /> Tableau de bord <span className="muted small">· toujours</span>
              </label>
              {pages.map((p) => {
                const locked = p === "capacite" && role === "editor" && !draft.infra;
                return (
                  <label key={p} className={`ra-row ${locked ? "off" : ""}`} title={locked ? "Cochez d'abord « Voir l'infrastructure »" : undefined}>
                    <input type="checkbox" checked={draft.pages.includes(p)} disabled={locked} onChange={() => togglePage(p)} /> {PAGE_LABEL[p]}
                  </label>
                );
              })}
            </div>
            <div>
              <div className="group-t">Droits</div>
              <label className="ra-row">
                <input type="checkbox" checked={draft.write} onChange={(e) => setRight("write", e.target.checked)} /> {role === "editor" ? "Déclarer et modifier les fiches" : "Modifier les directions et les données"}
              </label>
              {role === "editor" && (
                <label className="ra-row">
                  <input type="checkbox" checked={draft.validate} onChange={(e) => setRight("validate", e.target.checked)} /> Valider les déclarations
                </label>
              )}
              <label className="ra-row">
                <input type="checkbox" checked={draft.costs} onChange={(e) => setRight("costs", e.target.checked)} /> Voir et saisir coûts et contrats
              </label>
              {role === "editor" && (
                <label className="ra-row">
                  <input type="checkbox" checked={draft.infra} onChange={(e) => setRight("infra", e.target.checked)} /> Voir l'infrastructure
                  <span className="muted small">(capacité, schémas réseau, découverte, parc)</span>
                </label>
              )}
              <div className="ra-sum" aria-live="polite">
                <div className="muted small">Ils verront</div>
                <div>
                  Tableau de bord{shown.length ? ", " : ""}
                  {shown.map((p) => PAGE_LABEL[p]).join(", ")}
                  {limits.length ? ` — ${limits.join(", ")}` : ""}.
                </div>
              </div>
            </div>
          </div>
          <div className="row ra-actions">
            {!custom && !dirty && <span className="muted small grow">Réglage d'origine : tout ce que le rôle avait jusqu'ici.</span>}
            {(custom || dirty) && <span className="grow" />}
            {custom && (
              <Btn small icon="RotateCcw" onClick={reset}>
                Revenir au réglage d'origine
              </Btn>
            )}
            <Btn small kind="primary" icon="Check" disabled={!dirty} onClick={doSave}>
              Enregistrer
            </Btn>
          </div>
        </div>
      </div>
      <p className="muted small">
        <Icon name="Info" size={13} /> Un compte connecté voit le changement à son prochain chargement de page. Chaque enregistrement est inscrit au journal d'audit.
      </p>
    </div>
  );
}
