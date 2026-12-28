import React, { useEffect, useMemo, useState } from "react";
import { isCostField } from "../model/access";
import { useStore } from "../model/store";
import type { Entity, EntityType, RelationKind } from "../model/types";
import { RELATIONS, TYPES, fieldsFor, riskScore, fieldVisible } from "../model/schema";
import { Badge, Btn, Crit, EntityLink, EntityPicker, FieldInput, Icon, Tabs, TypeChip, fmtDate, fmtValue, Hint } from "./kit";
import { computeImpact } from "../model/graph";
import { go } from "./nav";
import { helpFor } from "../model/help";
import { profileHandlers } from "../model/infra";
import { proposeName } from "../model/catalog";
import { printLabels } from "./labels";
import { MoreMenu } from "./MoreMenu";
import { fieldPatch, fieldValue } from "../model/fields";
import { essentials, annualCost, bestExit, completeness, costPerRealUser, euro, isPending, licenseUsage, monthlyCost, needsReview, noticeDeadline, realUsers, riskScore as depScore, solTypes } from "../model/solution";
import type { FieldDef } from "../model/types";

const visible = fieldVisible;
/** Champs visibles pour le rôle courant (les champs « DSI » sont masqués aux déclarants) */
// Rôles et accès (28 décembre) : un contributeur qui ne voit pas les coûts ne voit pas leurs champs
const forRole = (defs: FieldDef[]) => {
  const st = useStore.getState();
  const noCost = st.hidesCosts();
  return (st.role() === "declarant" ? defs.filter((d) => !d.dsiOnly && !d.hidden) : defs.filter((d) => !d.hidden)).filter((d) => !(noCost && isCostField(d)));
};
const empty = (v: any) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);

type Tab = "fiche" | "liens" | "flux" | "conformite" | "historique";

/**
 * Fiche d'un objet, dans une fenêtre au centre de l'écran, sur toutes les pages.
 * (« docked » : ancien panneau à droite, gardé en option.)
 */
export function EntityPanel({ id, onClose, startEditing, docked }: { id: string; onClose: () => void; startEditing?: boolean; docked?: boolean }) {
  const db = useStore((s) => s.db);
  const e = db.entities[id];
  const [tab, setTab] = useState<Tab>("fiche");
  const [edit, setEdit] = useState(!!startEditing);
  // Échap ferme la fiche, sauf pendant une modification (rien ne se perd par mégarde)
  // La fiche passe au-dessus des autres fenêtres : Échap la ferme elle seule, la fenêtre d'en dessous reste
  useEffect(() => {
    if (docked) return;
    const k = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.stopPropagation();
      if (!edit) onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [edit, onClose, docked]);
  const frame = (node: React.ReactElement) =>
    docked ? (
      node
    ) : (
      <div className="panel-overlay" onMouseDown={(ev) => ev.target === ev.currentTarget && !edit && onClose()}>
        {node}
      </div>
    );
  const canWrite = useStore((s) => s.canWrite);
  const canEdit = useStore((s) => s.canEdit);
  const validate = useStore((s) => s.validateEntity);
  const isDsi = useStore((s) => s.isDsi)();
  const declarant = useStore((s) => s.role)() === "declarant";
  // Les vues de cartographie s'ouvrent aux déclarants qui ont ce périmètre
  const myScopes = useStore((s) => s.scopes)();
  const canMap = !declarant || !!myScopes.cartographie;
  const [watching, setWatching] = useState(false);
  const [watchPrompt, setWatchPrompt] = useState<string>();
  const watchMarket = useStore((s) => s.watchMarket);
  const notify = useStore((s) => s.notify);
  const upsert = useStore((s) => s.upsertEntity);
  const myUnit = useStore((s) => s.me?.org_unit);
  if (!e)
    return frame(
      <aside className={`panel ${docked ? "" : "center"}`}>
        <div className="panel-h">
          <span className="muted">Objet supprimé</span>
          <button className="icon-btn" onClick={onClose}>
            <Icon name="X" />
          </button>
        </div>
      </aside>
    );
  const m = TYPES[e.type];
  const rels = db.relations.filter((r) => r.from === id || r.to === id).length;
  const asm = db.assessments.filter((a) => a.entityId === id).length;

  return frame(
    <aside className={`panel ${docked ? "" : "center"}`} role="dialog" aria-modal={!docked} aria-label={e.name}>
      <div className="panel-h" style={{ borderTop: `3px solid ${m.color}` }}>
        <div className="grow">
          <div className="row gap-s">
            <TypeChip type={e.type} label={e.type === "process" ? e.f.level || m.label : e.type === "infra" ? e.f.kind || m.label : e.type === "device" ? e.f.kind || m.label : m.label} />
            {e.code && e.type !== "application" && <span className="mono muted small">{e.code}</span>}
            {e.source && e.source !== "manuel" && <Badge color="#7c3aed">{e.source}</Badge>}
            {e.type === "application" && solTypes(e.f).map((t) => <Badge key={t} color="#64748b">{t}</Badge>)}
            {isPending(e) && <Badge color="#b45309">À valider</Badge>}
            {e.type === "application" && e.f.allCompany && <Badge color="#0e7490" title="Utilisé par tous les salariés : rien à ajouter pour votre direction">Toute l'entreprise</Badge>}
          </div>
          <h2>{e.name}</h2>
          {e.description && !edit && <p className="muted small">{e.description}</p>}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Fermer">
          <Icon name="X" />
        </button>
      </div>
      <div className="panel-actions">
        {isPending(e) && canWrite("validate") && !edit && (
          <Btn small kind="primary" icon="CircleCheck" onClick={() => validate(e.id)}>
            Valider la déclaration
          </Btn>
        )}
        {!edit && canEdit(e) && e.type === "application" && (
          <Btn small kind={declarant ? "primary" : "default"} icon="ListChecks" title="Étape par étape, à partir de la première étape pas finie" onClick={() => (window as any).__complete(e.id)}>
            Compléter
          </Btn>
        )}
        {!edit && canEdit(e) && !(declarant && e.type === "application") && (
          <Btn small icon="Pencil" onClick={() => (setEdit(true), setTab("fiche"))}>
            {e.type === "application" ? "Tout modifier" : "Modifier"}
          </Btn>
        )}
        {/* Point 21 : un clic pour dire « nous aussi », sans ouvrir le formulaire */}
        {!edit && e.type === "application" && canEdit(e) && myUnit && !e.f.allCompany && !(e.f.userServices || []).includes(myUnit) && e.f.ownerService !== myUnit && (
          <Btn
            small
            icon="UsersRound"
            title={`Ajoute ${db.entities[myUnit]?.name} aux utilisateurs de cette solution`}
            onClick={() => {
              upsert({ ...e, f: { ...e.f, userServices: [...(e.f.userServices || []), myUnit] } }, { silent: true });
              notify(`${db.entities[myUnit]?.name} ajouté aux utilisateurs de ${e.name}`);
            }}
          >
            Nous l'utilisons aussi
          </Btn>
        )}
        {e.type === "application" && declarant && !edit && (() => {
          const es = essentials(e.f, e.name);
          return es.ok ? (
            <Badge color="#018752">L'essentiel est renseigné</Badge>
          ) : (
            <span className="muted small" title="Qui l'utilise, son coût, sa criticité (dépendance)">
              Il manque : {es.missing.join(", ")}
            </span>
          );
        })()}
        <span className="grow" />
        {/* Retour de Guilhem (23 décembre) : la vue des liens en un clic */}
        {!edit && LINK_TYPES.includes(e.type) && (
          <Btn small icon="Share2" title="Ce dont il a besoin et ce qu'il alimente, sur la carte" onClick={() => (go("carto", { mode: "liens", focus: e.id, sens: "both" }), onClose())}>
            Voir ses liens
          </Btn>
        )}
        {!edit && <MoreMenu e={e} onClose={onClose} onWatch={setWatchPrompt} />}
      </div>
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        items={[
          { id: "fiche", label: "Fiche" },
          { id: "liens", label: "Dépendances", count: rels },
          ...((declarant && !myScopes.conformite) || ["device", "profile", "arrival"].includes(e.type) ? [] : [{ id: "conformite" as Tab, label: "Conformité", count: asm }]),
          { id: "historique", label: "Historique" },
        ]}
      />
      <div className="panel-b">
        {tab === "fiche" && e.f.review && !edit && <ReviewBox e={e} onHistory={() => setTab("historique")} />}
        {watchPrompt !== undefined && <WatchFallback e={e} prompt={watchPrompt} onClose={() => setWatchPrompt(undefined)} />}
        {tab === "fiche" && (edit ? <EditForm e={e} onDone={() => setEdit(false)} /> : <ReadFields e={e} />)}
        {tab === "liens" && <Links e={e} />}
        {tab === "liens" && LINK_TYPES.includes(e.type) && (
          <button className="link mt-s" onClick={() => (go("carto", { mode: "liens", focus: e.id, sens: "both" }), onClose())}>
            Voir ces liens sur la carte →
          </button>
        )}
        {tab === "flux" && <Flows e={e} />}
        {tab === "conformite" && <Compliance e={e} />}
        {tab === "historique" && <History e={e} />}
      </div>
    </aside>
  );
}

function ReadFields({ e }: { e: Entity }) {
  const db = useStore((s) => s.db);
  const defs = forRole(fieldsFor(e.type, db.customFields[e.type]));
  const groups = [...new Set(defs.map((d) => d.group || "Autres"))];
  const impact = useMemo(() => (["application", "infra"].includes(e.type) ? computeImpact(db, e.id) : null), [db, e.id, e.type]);
  const procs = impact ? [...impact.impacted.keys()].map((k) => db.entities[k]).filter((x) => x?.type === "process") : [];
  const shown = defs.filter((d) => visible(d, e.f));
  const filled = groups.filter((g) => shown.some((d) => (d.group || "Autres") === g && !empty(fieldValue(e.f, d))));
  const blank = groups.filter((g) => !filled.includes(g));
  const subs = e.type === "application" ? Object.values(db.entities).filter((x) => x.type === "application" && x.f.parentSolution === e.id) : [];
  return (
    <div className="stack">
      {isPending(e) && (
        <div className="callout warn">
          <Icon name="Hourglass" />
          <div>
            Déclarée par <strong>{e.f.declaredByName || e.f.declaredBy || "un référent métier"}</strong>, en attente de validation par la DSI. Le déclarant peut la modifier ou la retirer tant qu'elle n'est pas validée.
          </div>
        </div>
      )}
      {e.type === "application" && <SolutionSummary e={e} />}
      {subs.length > 0 && (
        <div>
          <div className="group-t">Sous-solutions</div>
          <div className="row wrap gap-s">
            {subs.map((x) => (
              <EntityLink key={x.id} e={x} />
            ))}
          </div>
        </div>
      )}
      {impact && (
        <div className="callout">
          <Icon name="Zap" />
          <div>
            <strong>{impact.impacted.size - 1}</strong> objet(s) dépendent de cet élément, dont <strong>{procs.length}</strong> processus/activités métier
            {procs.length > 0 && (
              <div className="row wrap gap-s mt-s">
                {procs.slice(0, 6).map((p) => (
                  <EntityLink key={p.id} e={p} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {e.type === "risk" && (
        <div className="callout warn">
          <Icon name="ShieldAlert" />
          <div>
            Score brut <strong>{riskScore(e.f)}</strong> / 16 — résiduel <strong>{e.f.residual || "—"}</strong>
          </div>
        </div>
      )}
      <div className="read-groups">
      {filled.map((g) => (
        <div key={g} className="read-group">
          <div className="group-t">{g}</div>
          <dl className="kv">
            {shown
              .filter((d) => (d.group || "Autres") === g && (d.type !== "alternatives" || !empty(e.f[d.key])))
              .map((d) => (
                <React.Fragment key={d.key}>
                  <dt>
                    {d.label}
                    {d.custom && <span className="cf">perso</span>}
                    <Hint text={d.help} />
                  </dt>
                  <dd>{d.key === "controls" ? <Controls text={e.f.controls} /> : fmtValue(d, fieldValue(e.f, d), db)}</dd>
                </React.Fragment>
              ))}
          </dl>
        </div>
      ))}
      </div>
      {blank.length > 0 && <div className="muted small">Non renseigné : {blank.join(", ")}.</div>}
      {e.f.validatedBy && (
        <div className="muted small">
          Déclaration validée par {e.f.validatedBy} le {fmtDate(e.f.validatedAt)}
        </div>
      )}
      <div className="muted small">
        Créé le {fmtDate(e.createdAt)} · modifié le {fmtDate(e.updatedAt, true)}
      </div>
    </div>
  );
}

function SolutionSummary({ e }: { e: Entity }) {
  const f = e.f;
  const c = completeness(f);
  const risk = depScore(f);
  const usage = licenseUsage(f);
  const deadline = noticeDeadline(f);
  const exit = bestExit(f);
  const days = deadline ? Math.round((new Date(deadline).getTime() - Date.now()) / 86400000) : undefined;
  const riskColor = risk >= 60 ? "#EF3125" : risk >= 35 ? "#d97706" : "#018752";
  // Déclarant : ni coûts ni échéances de contrat (réservés à la DSI)
  const declarant = useStore((s) => s.role)() === "declarant";
  if (declarant) {
    const c = completeness(f, { declarant: true });
    return (
      <div className="sol-sum">
        <div>
          <span>Utilisateurs réels</span>
          <b>{realUsers(f) ?? "—"}</b>
          <small>{usage !== undefined ? `${usage.toLocaleString("fr-FR")} % des ${f.licensesTotal} licences` : "licences non renseignées"}</small>
        </div>
        <div>
          <span>Criticité</span>
          <b>{f.criticality || "—"}</b>
          <small>{f.criticality ? "si l'outil s'arrête" : "à renseigner"}</small>
        </div>
        <div className="sol-comp" title={c.missing.length ? "Manque : " + c.missing.join(", ") : "Fiche complète"}>
          <span>Fiche complète à {c.score} %</span>
          <div className="comp-bar">
            <div style={{ width: c.score + "%", background: c.score >= 80 ? "#018752" : c.score >= 50 ? "#d97706" : "#EF3125" }} />
          </div>
          {c.missing.length > 0 && <small>Manque : {c.missing.join(", ")}</small>}
        </div>
      </div>
    );
  }
  return (
    <div className="sol-sum">
      <div>
        <span>Coût mensuel</span>
        <b>{annualCost(f) > 0 ? euro(monthlyCost(f)) : f.costModel === "Gratuit" ? "Gratuit" : "—"}</b>
        <small>{annualCost(f) > 0 ? `${euro(annualCost(f))} / an` : "non renseigné"}</small>
      </div>
      <div>
        <span>Utilisateurs réels</span>
        <b>{realUsers(f) ?? "—"}</b>
        <small>
          {usage !== undefined ? `${usage.toLocaleString("fr-FR")} % des ${f.licensesTotal} licences` : "licences non renseignées"}
          {costPerRealUser(f) !== undefined && ` · ${euro(costPerRealUser(f), 2)}/mois chacun`}
        </small>
      </div>
      <div>
        <span>Risque de dépendance</span>
        <b style={{ color: riskColor }}>{risk}/100</b>
        <small>
          {f.criticality ? `criticité ${f.criticality.toLowerCase()}` : "criticité inconnue"}
          {f.vendorMonopoly ? " · monopole" : ""}
          {exit.weeks !== undefined ? ` · sortie ≈ ${exit.weeks} sem.` : " · pas d'alternative chiffrée"}
        </small>
      </div>
      <div>
        <span>Échéance</span>
        <b style={{ color: days !== undefined && days < 180 ? "#EF3125" : undefined }}>{f.contractEnd ? fmtDate(f.contractEnd) : "—"}</b>
        <small>{deadline ? `dénoncer avant le ${fmtDate(deadline)}${days !== undefined && days < 0 ? " (dépassé)" : ""}` : "pas d'échéance"}</small>
      </div>
      <div className="sol-comp" title={c.missing.length ? "Manque : " + c.missing.join(", ") : "Fiche complète"}>
        <span>Fiche complète à {c.score} %</span>
        <div className="comp-bar">
          <div style={{ width: c.score + "%", background: c.score >= 80 ? "#018752" : c.score >= 50 ? "#d97706" : "#EF3125" }} />
        </div>
        {c.missing.length > 0 && <small>Manque : {c.missing.join(", ")}</small>}
      </div>
    </div>
  );
}

export function Controls({ text }: { text?: string }) {
  if (!text) return <span className="muted">—</span>;
  return (
    <ul className="controls">
      {text.split("\n").map((l, i) => {
        const done = /^\[x\]/i.test(l.trim());
        return (
          <li key={i} className={done ? "done" : ""}>
            <Icon name={done ? "CircleCheck" : "Circle"} size={14} />
            {l.replace(/^\[.?\]\s*/, "")}
          </li>
        );
      })}
    </ul>
  );
}

const NAME_LABEL: Partial<Record<string, string>> = { arrival: "Prénom et nom de la personne", device: "Nom de la fiche", flow: "Nom du flux", profile: "Nom du profil (le poste)" };

export function EditForm({ e, onDone, onCreated }: { e: Partial<Entity> & { type: EntityType }; onDone: () => void; onCreated?: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const del = useStore((s) => s.deleteEntity);
  const notify = useStore((s) => s.notify);
  const [name, setName] = useState(e.name || "");
  // Point 85 : le nom d'une solution déclarée ne change que par un administrateur
  const roleNow = useStore((s) => s.role)();
  const nameLocked = e.type === "application" && !!useStore.getState().db.entities[e.id] && roleNow !== "admin" && roleNow !== "superadmin";
  const [code, setCode] = useState(e.code || "");
  const [desc, setDesc] = useState(e.description || "");
  const [f, setF] = useState<Record<string, any>>(() => (e.type === "profile" && !(e.f?.handlers || []).length ? { ...(e.f || {}), handlers: profileHandlers(e as Entity) } : { ...(e.f || {}) }));
  const [armed, setArmed] = useState(false);
  // Déclarant (point 48) : « Sécurité » d'une solution est complétée par la DSI ; « Liens » lui est ouvert depuis le 18 décembre
  const declarantForm = useStore.getState().role() === "declarant" && e.type === "application";
  const defs = forRole(fieldsFor(e.type, db.customFields[e.type])).filter((d) => !(declarantForm && d.group === "Sécurité"));
  const groups = [...new Set(defs.filter((d) => visible(d, f)).map((d) => d.group || "Autres"))];
  const isNew = !e.id || !db.entities[e.id];
  const role = useStore((s) => s.role)();
  const me = useStore((s) => s.username)();
  // Un déclarant ne retire que ses propres déclarations encore en attente
  const canDelete = role !== "declarant" || (e.f?.validation === "À valider" && e.f?.declaredBy === me);
  // Un code court n'a de sens que pour les objets techniques qu'on cite souvent (serveurs, processus, données)
  const showCode = e.type === "infra" || (!!e.code && !["application", "data"].includes(e.type));
  // Nom proposé quand il se déduit : « Source → Destination » pour un flux, « Type – site – n° de série » pour un matériel
  const autoName =
    e.type === "flow" && f.source && f.target
      ? `${db.entities[f.source]?.name || "?"} → ${db.entities[f.target]?.name || "?"}`
      : e.type === "device" && f.kind
        ? proposeName({ kind: f.kind, serial: f.serial, site: db.entities[f.site]?.name, model: f.model, quantity: Number(f.quantity) > 1 ? Number(f.quantity) : undefined })
        : "";

  const save = () => {
    const finalName = name.trim() || autoName;
    if (!finalName) return notify(e.type === "arrival" ? "Indiquez le prénom et le nom de la personne" : "Le nom est obligatoire", "err");
    if (code && Object.values(db.entities).some((x) => x.id !== e.id && x.code && x.code.toUpperCase() === code.trim().toUpperCase()))
      return notify(`Le code « ${code.toUpperCase()} » est déjà utilisé`, "err");
    if (e.type === "flow" && (!f.source || !f.target)) return notify("Un flux doit avoir une source et une destination", "err");
    const missing = defs.filter((d) => d.required && visible(d, f) && empty(f[d.key])).map((d) => d.label);
    if (missing.length) return notify(`À renseigner : ${missing.join(", ")}`, "err");
    if (f.parentSolution && f.parentSolution === e.id) return notify("Une solution ne peut pas faire partie d'elle-même", "err");
    if (Array.isArray(f.alternatives)) f.alternatives = f.alternatives.filter((a: any) => a && a.name && String(a.name).trim());
    const saved = upsert({ ...e, name: finalName, code: code.trim() ? code.trim().toUpperCase() : undefined, description: desc || undefined, f });
    notify(isNew ? (saved.f?.validation === "À valider" ? "Déclaration envoyée : la DSI va la valider" : "Objet créé") : "Modifications enregistrées");
    onCreated?.(saved.id);
    onDone();
  };
  return (
    <div className="stack">
      {role === "declarant" && !isNew && e.f?.validation !== "À valider" && (
        <div className="callout">
          <Icon name="Info" />
          <div>Votre modification sera enregistrée tout de suite et tracée au journal. La DSI la relira et pourra vous poser une question.</div>
        </div>
      )}
      <div className="form-grid">
        <label className={showCode ? "span2" : "span3"}>
          <span className="lbl">
            {NAME_LABEL[e.type] || "Nom"} {autoName ? "" : "*"} <Hint text={helpFor(e.type, "name")} />
          </span>
          <input autoFocus value={name} disabled={nameLocked} title={nameLocked ? "Le nom d'une solution ne se change plus après sa déclaration : demandez à un administrateur" : undefined} placeholder={autoName ? `${autoName} (proposé)` : ""} onChange={(ev) => setName(ev.target.value)} />
        </label>
        {showCode && (
          <label>
            <span className="lbl">
              Code <Hint text={helpFor(e.type, "code") || "Code court facultatif et unique, pour retrouver la fiche rapidement."} />
            </span>
            <input value={code} onChange={(ev) => setCode(ev.target.value)} placeholder="ex. ERP" />
          </label>
        )}
        {e.type !== "arrival" && e.type !== "device" && (e.type !== "application" || !!desc) && <label className="span3">
          <span className="lbl">
            Description <Hint text={helpFor(e.type, "description") || "Quelques mots libres pour préciser."} />
          </span>
          <textarea rows={2} value={desc} onChange={(ev) => setDesc(ev.target.value)} />
        </label>}
      </div>
      {groups.map((g) => (
        <fieldset key={g}>
          <legend>{g}</legend>
          <div className="form-grid">
            {defs
              .filter((d) => (d.group || "Autres") === g && visible(d, f))
              .map((d) => (
                <label key={d.key} className={["textarea", "refs", "multiselect", "alternatives", "handlers", "applist", "costsplit", "hostsplit"].includes(d.type) ? "span3" : ""} >
                  <span className="lbl">
                    {d.label}
                    {d.required && " *"}
                    {d.custom && <span className="cf">perso</span>}
                    <Hint text={d.help} />
                  </span>
                  <FieldInput def={d} value={fieldValue(f, d)} onChange={(v) => setF((p) => ({ ...p, ...fieldPatch(db, d, v, p) }))} />
                </label>
              ))}
          </div>
        </fieldset>
      ))}
      <div className="row gap-s sticky-actions">
        <Btn kind="primary" icon="Check" onClick={save}>
          Enregistrer
        </Btn>
        <Btn kind="ghost" onClick={onDone}>
          Annuler
        </Btn>
        <span className="grow" />
        {!isNew && canDelete && (
          <Btn
            kind="danger"
            icon={armed ? "TriangleAlert" : "Trash2"}
            title="Les liens associés seront retirés ; l'historique est conservé"
            onClick={() => {
              if (!armed) return setArmed(true);
              del(e.id!);
              notify("Objet supprimé", "warn");
            }}
          >
            {armed ? "Confirmer la suppression" : "Supprimer"}
          </Btn>
        )}
      </div>
    </div>
  );
}

/** Modification d'un déclarant à relire : la DSI la marque comme revue ou pose une question. */
function ReviewBox({ e, onHistory }: { e: Entity; onHistory: () => void }) {
  const isDsi = useStore((s) => s.isDsi)();
  const me = useStore((s) => s.username)();
  const review = useStore((s) => s.reviewEntity);
  const answer = useStore((s) => s.answerQuestion);
  const notify = useStore((s) => s.notify);
  const [q, setQ] = useState<string | null>(null);
  const [a, setA] = useState("");
  const f = e.f;
  const question = f.review === "Question";
  if (!isDsi && f.reviewBy !== me) return null;
  return (
    <div className={`callout ${question ? "warn" : ""} mb`}>
      <Icon name={question ? "MessageCircleQuestion" : "Eye"} />
      <div className="grow stack-s">
        <div>
          {question ? (
            <>
              <b>Question de {f.dsiQuestionBy || "la DSI"}</b> à {f.reviewByName || f.reviewBy}
            </>
          ) : (
            <>
              <b>Modifiée par {f.reviewByName || f.reviewBy}</b> le {fmtDate(f.reviewAt, true)}, à relire par la DSI
            </>
          )}
          {f.reviewFields?.length > 0 && <div className="muted small">Champs touchés : {f.reviewFields.map((k: string) => fieldsFor("application").find((d) => d.key === k)?.label || k).join(", ")}</div>}
        </div>
        {f.dsiQuestion && <div className="quote">{f.dsiQuestion}</div>}
        {f.dsiAnswer && (
          <div className="small">
            <b>Réponse :</b> {f.dsiAnswer}
          </div>
        )}
        {question && !isDsi && (
          <div className="row gap-s">
            <input className="grow" placeholder="Votre réponse…" value={a} onChange={(ev) => setA(ev.target.value)} />
            <Btn small kind="primary" icon="Send" disabled={!a.trim()} onClick={() => (answer(e.id, a.trim()), setA(""), notify("Réponse envoyée à la DSI"))}>
              Répondre
            </Btn>
          </div>
        )}
        {isDsi && q === null && (
          <div className="row gap-s">
            <Btn small kind="primary" icon="CircleCheck" onClick={() => (review(e.id, "done"), notify("Modification relue"))}>
              Marquer comme revue
            </Btn>
            <Btn small icon="MessageCircleQuestion" onClick={() => setQ("")}>
              Poser une question
            </Btn>
            <Btn small kind="ghost" icon="History" onClick={onHistory}>
              Voir l'historique
            </Btn>
          </div>
        )}
        {isDsi && q !== null && (
          <div className="stack-s">
            <textarea rows={2} autoFocus placeholder="Ex. Pouvez-vous préciser qui paie l'abonnement ?" value={q} onChange={(ev) => setQ(ev.target.value)} />
            <div className="row gap-s">
              <Btn small kind="primary" icon="Send" disabled={!q.trim()} onClick={() => (review(e.id, "question", q.trim()), setQ(null), notify("Question envoyée au déclarant"))}>
                Envoyer la question
              </Btn>
              <Btn small kind="ghost" onClick={() => setQ(null)}>
                Annuler
              </Btn>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Sans serveur IA : la requête à copier dans l'assistant de son choix, et une recherche web prête. */
function WatchFallback({ e, prompt, onClose }: { e: Entity; prompt: string; onClose: () => void }) {
  const notify = useStore((s) => s.notify);
  const text = prompt || `Quelles alternatives à ${e.name}${e.f.editor ? ` (${e.f.editor})` : ""} existent sur le marché, en privilégiant les éditeurs européens ?`;
  return (
    <div className="callout mb">
      <Icon name="Compass" />
      <div className="grow stack-s">
        <div>
          <b>Veille du marché</b> : aucun serveur IA n'est encore branché. Copiez cette demande dans l'assistant IA de Dyneff, puis collez la réponse dans le champ « Veille du marché » de la fiche.
        </div>
        <textarea readOnly rows={5} value={text} />
        <div className="row gap-s">
          <Btn small icon="Copy" onClick={() => navigator.clipboard.writeText(text).then(() => notify("Demande copiée"))}>
            Copier la demande
          </Btn>
          <a className="btn btn-sm" href={`https://www.google.com/search?q=${encodeURIComponent(`alternative ${e.name} ${e.f.editor || ""} logiciel`)}`} target="_blank" rel="noreferrer">
            Chercher sur le web
          </a>
          <span className="grow" />
          <Btn small kind="ghost" onClick={onClose}>
            Fermer
          </Btn>
        </div>
      </div>
    </div>
  );
}

const LINK_TYPES: EntityType[] = ["application", "infra", "data"];

/** inForm : affiché dans l'étape « Dépendances » du formulaire de création, où tout est facultatif (28 décembre) */
export function Links({ e, inForm }: { e: Entity; inForm?: boolean }) {
  const db = useStore((s) => s.db);
  const add = useStore((s) => s.addRelation);
  const remove = useStore((s) => s.removeRelation);
  const writable = useStore((s) => s.canEdit(e));
  const declarant = useStore((s) => s.role)() === "declarant";
  // Déclarant : quatre liens en mots simples (point 10)
  const SIMPLE: RelationKind[] = ["depends_on", "hosted_on", "uses_data", "provided_by"];
  const kinds = (Object.keys(RELATIONS) as RelationKind[]).filter((k) => (RELATIONS[k].from.includes(e.type) || RELATIONS[k].to.includes(e.type)) && (!declarant || SIMPLE.includes(k)));
  const [kind, setKind] = useState<string>("");
  const [target, setTarget] = useState<string>();
  const [role, setRole] = useState("");
  const [dir, setDir] = useState<"out" | "in">("out");
  const options = kinds.flatMap((k) => {
    const r = RELATIONS[k];
    const o: { v: string; label: string; k: RelationKind; dir: "out" | "in"; types: EntityType[] }[] = [];
    if (r.from.includes(e.type)) o.push({ v: `${k}:out`, label: `${r.label} →`, k, dir: "out", types: r.to });
    if (r.to.includes(e.type)) o.push({ v: `${k}:in`, label: `← ${r.inverse}`, k, dir: "in", types: r.from });
    return o;
  });
  const cur = options.find((o) => o.v === kind);

  const parentChildren = Object.values(db.entities).filter((x) => (x.type === "process" || x.type === "actor") && x.f.parent === e.id);
  const groups = new Map<string, { rid: string; other: Entity; role?: string }[]>();
  for (const r of db.relations) {
    if (r.from !== e.id && r.to !== e.id) continue;
    const out = r.from === e.id;
    const other = db.entities[out ? r.to : r.from];
    if (!other) continue;
    const label = out ? RELATIONS[r.kind].label : RELATIONS[r.kind].inverse;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push({ rid: r.id, other, role: r.role });
  }
  const risks = Object.values(db.entities).filter((x) => x.type === "risk" && (x.f.targets || []).includes(e.id));
  return (
    <div className="stack">
      {writable && declarant && !inForm && (
        <p className="muted small">
          Un lien veut dire « l'un ne marche pas sans l'autre », quelle que soit la technique (API, fichier, saisie à la main…). Ne mettez que ceux que vous connaissez : la DSI
          complétera.
        </p>
      )}
      {writable && <div className="addrel">
        <select value={kind} onChange={(ev) => (setKind(ev.target.value), setTarget(undefined), setDir(ev.target.value.endsWith(":in") ? "in" : "out"))}>
          <option value="">+ Ajouter un lien…</option>
          {options.map((o) => (
            <option key={o.v} value={o.v}>
              {o.label}
            </option>
          ))}
        </select>
        {cur && (
          <>
            <EntityPicker value={target} onChange={setTarget} types={cur.types} exclude={[e.id]} />
            {RELATIONS[cur.k].roles && (
              <select value={role} onChange={(ev) => setRole(ev.target.value)}>
                <option value="">{cur.k === "depends_on" ? "Comment ?" : "Rôle…"}</option>
                {RELATIONS[cur.k].roles!.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            )}
            <Btn
              kind="primary"
              small
              icon="Plus"
              disabled={!target}
              onClick={() => {
                if (!target) return;
                dir === "out" ? add(cur.k, e.id, target, role || undefined) : add(cur.k, target, e.id, role || undefined);
                setTarget(undefined);
                setRole("");
              }}
            >
              Lier
            </Btn>
          </>
        )}
      </div>}
      {[...groups.entries()].map(([label, items]) => (
        <div key={label}>
          <div className="group-t">{label}</div>
          <ul className="linklist">
            {items.map((it) => (
              <li key={it.rid}>
                <EntityLink e={it.other} />
                {it.role && <Badge>{it.role}</Badge>}
                <span className="grow" />
                {writable && <button className="icon-btn sm" title="Retirer le lien" onClick={() => remove(it.rid)}>
                  <Icon name="Unlink" size={14} />
                </button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {parentChildren.length > 0 && (
        <div>
          <div className="group-t">Éléments rattachés</div>
          <ul className="linklist">
            {parentChildren.map((c) => (
              <li key={c.id}>
                <EntityLink e={c} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {risks.length > 0 && (
        <div>
          <div className="group-t">Risques identifiés</div>
          <ul className="linklist">
            {risks.map((r) => (
              <li key={r.id}>
                <EntityLink e={r} />
                <span className="grow" />
                <Badge color={riskScore(r.f) >= 9 ? "#EF3125" : "#d97706"}>score {riskScore(r.f)}</Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!groups.size && !parentChildren.length && !risks.length &&
        (inForm ? (
          <p className="muted">Aucun lien pour l'instant. Ce n'est pas grave : vous pouvez passer à l'étape suivante.</p>
        ) : (
          <p className="muted">Aucun lien. Un objet isolé est souvent un objet oublié : reliez-le à un processus, un hébergement ou un responsable.</p>
        ))}
    </div>
  );
}

function Flows({ e }: { e: Entity }) {
  const db = useStore((s) => s.db);
  const flows = Object.values(db.entities).filter((f) => f.type === "flow" && (f.f.source === e.id || f.f.target === e.id || f.f.via === e.id));
  return (
    <div className="stack">
      <table className="tbl compact">
        <thead>
          <tr>
            <th>Sens</th>
            <th>Flux</th>
            <th>Avec</th>
            <th>Données</th>
          </tr>
        </thead>
        <tbody>
          {flows.map((f) => {
            const out = f.f.source === e.id;
            const via = f.f.via === e.id;
            const other = db.entities[via ? f.f.source : out ? f.f.target : f.f.source];
            return (
              <tr key={f.id}>
                <td>{via ? <Badge color="#7c3aed">via</Badge> : out ? <Badge color="#0e7490">sortant</Badge> : <Badge color="#018752">entrant</Badge>}</td>
                <td>
                  <EntityLink e={f} />
                  <div className="muted small">
                    {f.f.protocol}
                    {f.f.port ? `:${f.f.port}` : ""} · {f.f.frequency || "—"} {f.f.encrypted === false && <Badge color="#EF3125">non chiffré</Badge>}
                  </div>
                </td>
                <td>
                  <EntityLink e={other} />
                </td>
                <td>{(f.f.data || []).length ? (f.f.data || []).map((d: string) => <div key={d}><EntityLink e={db.entities[d]} /></div>) : <Badge color="#d97706">à qualifier</Badge>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!flows.length && <p className="muted">Aucun flux déclaré.</p>}
    </div>
  );
}

function Compliance({ e }: { e: Entity }) {
  const db = useStore((s) => s.db);
  const set = useStore((s) => s.setAssessment);
  // Les évaluations restent à la DSI : le déclarant « Pilotage » les consulte
  const writable = useStore((s) => s.canEdit(e) && s.role() !== "declarant");
  const reqs = db.requirements.filter((r) => r.appliesTo.includes(e.type));
  const colors: Record<string, string> = { Conforme: "#018752", Partiel: "#d97706", "Non conforme": "#EF3125", "Non applicable": "#94a3b8", "Non évalué": "#94a3b8" };
  return (
    <div className="stack">
      {!reqs.length && <p className="muted">Aucune exigence ne s'applique à ce type d'objet.</p>}
      {reqs.map((r) => {
        const a = db.assessments.find((x) => x.requirementId === r.id && x.entityId === e.id);
        const fw = db.frameworks.find((f) => f.id === r.frameworkId);
        return (
          <div key={r.id} className="req">
            <div className="row gap-s">
              <span className="mono small muted">{r.ref}</span>
              <span className="small muted">{fw?.name.split("(")[0]}</span>
            </div>
            <div className="req-t">{r.title}</div>
            <div className="row gap-s wrap">
              <select disabled={!writable} value={a?.status || "Non évalué"} style={{ color: colors[a?.status || "Non évalué"], fontWeight: 600 }} onChange={(ev) => set({ requirementId: r.id, entityId: e.id, status: ev.target.value as any, evidence: a?.evidence })}>
                {["Non évalué", "Conforme", "Partiel", "Non conforme", "Non applicable"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <input className="grow" readOnly={!writable} placeholder={writable ? "Preuve / commentaire (lien GED, rapport…)" : ""} defaultValue={a?.evidence || ""} onBlur={(ev) => writable && ev.target.value !== (a?.evidence || "") && set({ requirementId: r.id, entityId: e.id, status: a?.status || "Non évalué", evidence: ev.target.value })} />
            </div>
            {a?.assessedAt && (
              <div className="muted small">
                Évalué le {fmtDate(a.assessedAt)} par {a.assessedBy}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function History({ e }: { e: Entity }) {
  const db = useStore((s) => s.db);
  const items = db.audit.filter((a) => a.targetId === e.id);
  return (
    <ul className="timeline">
      {items.map((a) => (
        <li key={a.id}>
          <span className="t-dot" />
          <div>
            <strong>{a.action}</strong> {a.detail && <span className="muted">— {a.detail}</span>}
            <div className="muted small">
              {fmtDate(a.at, true)} · {a.by}
            </div>
          </div>
        </li>
      ))}
      <li>
        <span className="t-dot" />
        <div>
          <strong>création</strong> <span className="muted">— origine : {e.source || "manuel"}</span>
          <div className="muted small">{fmtDate(e.createdAt, true)}</div>
        </div>
      </li>
    </ul>
  );
}

export { Crit };
