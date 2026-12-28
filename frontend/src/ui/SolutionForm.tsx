import { helpFor } from "../model/help";
import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { DB, Entity, FieldDef } from "../model/types";
import { fieldVisible, fieldsFor } from "../model/schema";
import { Btn, FieldInput, Hint, Icon, Modal, openEntity } from "./kit";
import { fieldPatch, fieldValue } from "../model/fields";
import { useMsg } from "../model/messages";
import { MsgText } from "./MsgText";
import { Links } from "./EntityPanel";
import { isCostField } from "../model/access";

// =====================================================================
// Déclarer ou compléter une solution, étape par étape.
// - Étape 1 « L'essentiel » : seul le nom est obligatoire (8 décembre) ;
//   la fiche est créée en la quittant ; tout le reste est facultatif.
// - Chaque « Suivant » enregistre l'étape si quelque chose a changé ;
//   « Enregistrer et fermer » permet de finir plus tard.
// - « Compléter » rouvre à la première étape pas finie.
// =====================================================================

type Step = { label: string; short: string; groups?: string[]; keys?: string[]; rest?: boolean; links?: boolean };
/** Étapes (8 décembre) : l'essentiel, puis ce que Rémi demande en priorité (coût, solution de repli). Rien d'obligatoire sauf le nom. */
export const SOLUTION_STEPS: Step[] = [
  { label: "L'essentiel", short: "L'essentiel", groups: ["L'essentiel"], keys: ["solutionType", "editor", "provider", "otherNames", "businessPurpose", "purchasedBy", "ownerService", "userServices", "allCompany", "status", "plannedGoLive", "hostedApps"] },
  // Point 87 : l'essentiel = qui l'utilise, le coût et la dépendance (criticité) ; la solution de repli devient facultative
  { label: "Coût et dépendance", short: "Coût, dépendance", groups: ["Coût", "Coût détaillé (DSI)", "Contrat", "Organisation"], keys: ["criticality"] },
  { label: "Solution de repli et marché", short: "Repli, marché", groups: ["Marché", "Dépendance"] },
  { label: "Hébergement et PRA", short: "Hébergement, PRA", groups: ["Hébergement & PRA", "Conservation des données"], keys: ["technology"] },
  // Retour de Guilhem (23 décembre) : les dépendances dès la création, pour la DSI seulement
  { label: "Dépendances", short: "Dépendances", links: true },
  { label: "Reprise", short: "Reprise", groups: ["Reprise"] },
  { label: "Sécurité, licences et liens", short: "Sécurité, liens", groups: ["Sécurité", "Cycle de vie", "Liens", "Licences et utilisateurs"], keys: ["parentSolution", "tags"], rest: true },
];

/** Déclarant (point 48) : les deux premières étapes, puis le reste replié, « si vous savez » */
const MAIN_STEPS = 2;
/** Rubriques que le déclarant ne voit pas dans le formulaire : la DSI les complète.
 *  « Liens » est rendu au déclarant le 18 décembre : c'est le service métier qui connaît l'adresse de son outil. */
const DSI_FORM_GROUPS = ["Sécurité"];

const empty = (v: any) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Champs de chaque étape, pour ce rôle (un déclarant ne voit ni coûts ni contrat) */
function stepFields(db: DB, declarant: boolean, f: Record<string, any>): FieldDef[][] {
  // Rôles et accès (28 décembre) : sans les coûts, leurs champs disparaissent du formulaire
  const noCost = useStore.getState().hidesCosts();
  const all = fieldsFor("application", db.customFields.application)
    .filter((d) => !d.hidden && !(declarant && (d.dsiOnly || DSI_FORM_GROUPS.includes(d.group || ""))) && !(noCost && isCostField(d)))
    // Valeurs réservées à la DSI (statut « En projet ») retirées pour le déclarant
    .map((d) => (declarant && d.dsiValues ? { ...d, options: d.options?.filter((o) => !d.dsiValues!.includes(o)) } : d));
  const taken = new Set<string>();
  const out = SOLUTION_STEPS.map((s) => {
    const list = all.filter((d) => !taken.has(d.key) && ((s.keys || []).includes(d.key) || (s.groups || []).includes(d.group || "")));
    list.forEach((d) => taken.add(d.key));
    return list;
  });
  // Ce qui n'est rangé nulle part (champs personnalisés, rubriques ajoutées) va à la dernière étape
  const last = SOLUTION_STEPS.findIndex((s) => s.rest);
  out[last] = [...out[last], ...all.filter((d) => !taken.has(d.key) && d.group !== "Identité")];
  return out.map((list) => list.filter((d) => fieldVisible(d, f) && declarantSees(declarant, d, f)));
}

/** Achetés par la DSI (ou on ne sait pas) : le coût et le contrat sont pour elle (point 116) */
export const DSI_BOUGHT = ["La DSI", "Je ne sais pas"];
const DSI_COST_GROUPS = ["Coût", "Contrat"];
const DSI_COST_KEYS = ["funding", "billedBy"];

/** Point 116 : pour le référent, « Qui en répond » n'est demandé que pour « une autre direction » ; le coût, que s'il ne vient pas de la DSI */
function declarantSees(declarant: boolean, d: FieldDef, f: Record<string, any>): boolean {
  if (!declarant) return true;
  if (d.key === "ownerService") return !empty(f.ownerService) || f.purchasedBy === "Une autre direction";
  if (DSI_BOUGHT.includes(f.purchasedBy) && (DSI_COST_GROUPS.includes(d.group || "") || DSI_COST_KEYS.includes(d.key))) return false;
  return true;
}

/** Avancement d'une étape : champs remplis sur champs visibles */
const progress = (defs: FieldDef[], f: Record<string, any>) => ({ done: defs.filter((d) => !empty(f[d.key])).length, total: defs.length });

/** Première étape pas finie d'une fiche (pour « Compléter ») */
export function firstIncompleteStep(db: DB, e: Entity, declarant: boolean): number {
  // Un déclarant n'est renvoyé que vers les étapes principales : le reste est facultatif
  const steps = stepFields(db, declarant, e.f || {}).slice(0, declarant ? MAIN_STEPS : undefined);
  const i = steps.findIndex((defs) => {
    const p = progress(defs, e.f || {});
    return p.total > 0 && p.done < p.total;
  });
  return i < 0 ? 0 : i;
}

export function SolutionForm({ id, initial, initialName, start, onClose }: { id?: string; initial?: Record<string, any>; initialName?: string; start?: number; onClose: () => void }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const role = useStore((s) => s.role)();
  const declarant = role === "declarant";
  const existing = id ? db.entities[id] : undefined;
  // Point 85 : le nom ne change plus après la déclaration, sauf par un administrateur
  const nameLocked = !!existing && role !== "admin" && role !== "superadmin";
  const [eid, setEid] = useState<string | undefined>(existing?.id);
  const [name, setName] = useState(existing?.name || initialName || "");
  const me = useStore((s) => s.me);
  const [f, setF] = useState<Record<string, any>>(() => ({
    status: "En production",
    // Nouvelle fiche : la direction de la personne est pré-remplie comme utilisatrice
    ...(!existing && me?.org_unit && db.entities[me.org_unit] ? { userServices: [me.org_unit] } : {}),
    ...(existing?.f || initial || {}),
  }));
  const [step, setStep] = useState(start ?? 0);
  const [dirty, setDirty] = useState(false);
  const set = (k: string, v: any) => (setF((p) => ({ ...p, [k]: v })), setDirty(true));
  // Une saisie peut toucher plusieurs champs (ex. « Qui l'utilise » range les sociétés à part)
  const setDef = (d: FieldDef, v: any) => (setF((p) => ({ ...p, ...fieldPatch(db, d, v, p) })), setDirty(true));

  const steps = useMemo(() => stepFields(db, declarant, f), [db.customFields, declarant, f]);
  // Une étape sans aucun champ pour ce rôle n'est pas proposée
  const shown = SOLUTION_STEPS.map((s, i) => ({ ...s, i })).filter((s) => s.i === 0 || steps[s.i].length > 0 || (s.links && !declarant));
  const linkCount = eid ? db.relations.filter((r) => r.from === eid || r.to === eid).length : 0;
  const pos = shown.findIndex((s) => s.i === step);
  const isLast = pos === shown.length - 1;
  // Déclarant : fin des étapes principales (l'essentiel et le coût), puis étapes facultatives
  const optional = (i: number) => declarant && i >= MAIN_STEPS;
  const endOfMain = declarant && step === MAIN_STEPS - 1;
  const mIntro = useMsg("formIntro");
  const mOptional = useMsg("formOptional");
  const mBought = useMsg("formDsiBought");
  const mEnd = useMsg("formEndOfMain");
  const shortLabel = (st: Step) => (declarant && st.rest ? "Licences, liens" : st.short);

  // Doublons possibles : même nom, ou un nom contenu dans l'autre
  const similar = useMemo(() => {
    const n = norm(name);
    if (n.length < 3) return [];
    return byType(db, "application")
      .filter((a) => a.id !== eid)
      .filter((a) => [a.name, ...String(a.f.otherNames || "").split(",")].some((alias) => {
        const m = norm(alias);
        if (m.length < 3) return false;
        if (m === n || (m.length >= 3 && (m.includes(n) || n.includes(m)))) return true;
        // Tous les mots du nom le plus court se retrouvent dans l'autre (« Sage Paie » / « Sage 100 Paie »)
        const [short, long] = n.length <= m.length ? [n, m] : [m, n];
        const words = short.split(" ").filter((w) => w.length >= 3);
        return words.length >= 2 && words.every((w) => long.split(" ").includes(w));
      }))
      .slice(0, 3);
  }, [name, db, eid]);

  /** Enregistre si besoin ; renvoie false si l'étape 1 n'est pas complète */
  const persist = (): boolean => {
    if (!name.trim()) {
      notify("Donnez au moins un nom à la solution pour l'enregistrer", "err");
      setStep(0);
      return false;
    }
    if (f.parentSolution && f.parentSolution === eid) {
      notify("Une solution ne peut pas faire partie d'elle-même", "err");
      return false;
    }
    if (!eid || dirty) {
      const base = eid ? useStore.getState().db.entities[eid] : undefined;
      const clean = { ...f };
      // Types non renseignés : « Je ne sais pas », la DSI complétera
      if (empty(clean.solutionType)) clean.solutionType = ["Je ne sais pas"];
      if (Array.isArray(clean.hostedApps)) clean.hostedApps = clean.hostedApps.filter((a: any) => a && String(a.name || "").trim());
      if (Array.isArray(clean.alternatives)) clean.alternatives = clean.alternatives.filter((a: any) => a && a.name && String(a.name).trim());
      if (Array.isArray(clean.hostingBySociety)) clean.hostingBySociety = clean.hostingBySociety.filter((r: any) => r && (r.server || (r.entities || []).length));
      for (const k of Object.keys(clean)) if (clean[k] === undefined || (Array.isArray(clean[k]) && !clean[k].length && ["hostingBySociety", "costSplit", "contractEntities"].includes(k))) delete clean[k];
      // Renommée par un administrateur : l'ancien nom reste trouvable (point 86)
      if (existing && name.trim() !== existing.name) {
        const others = String(clean.otherNames || "").split(",").map((x: string) => x.trim()).filter(Boolean);
        if (!others.some((x: string) => x.toLowerCase() === existing.name.toLowerCase())) clean.otherNames = [...others, existing.name].join(", ");
      }
      const saved = upsert({ ...(base || { type: "application" as const }), name: nameLocked && existing ? existing.name : name.trim(), description: undefined, f: clean });
      if (!eid) {
        setEid(saved.id);
        notify(saved.f?.validation === "À valider" ? "Fiche créée : la DSI va la valider. Continuez ou terminez plus tard." : "Fiche créée");
      }
      setDirty(false);
    }
    return true;
  };
  const go = (i: number) => {
    if (i === step) return;
    if (!persist()) return;
    setStep(i);
  };
  const saveClose = () => {
    if (!persist()) return;
    notify(eid || dirty ? "Enregistré : vous pourrez compléter la fiche plus tard" : "Fiche enregistrée");
    onClose();
  };
  const finish = () => {
    // Champs personnalisés marqués « obligatoire » par l'administrateur (déconseillé) : vérifiés pour terminer seulement
    const req = fieldsFor("application", db.customFields.application).filter((d) => d.custom && d.required && !(declarant && d.dsiOnly) && fieldVisible(d, f) && empty(f[d.key]));
    if (req.length) {
      notify(`À renseigner pour terminer : ${req.map((d) => d.label).join(", ")}. Vous pouvez aussi enregistrer et fermer.`, "warn");
      return;
    }
    if (!persist()) return;
    notify("Fiche terminée, merci");
    onClose();
  };

  const field = (d: FieldDef) => (
    <label key={d.key} className={["textarea", "refs", "multiselect", "alternatives", "applist", "costsplit", "hostsplit"].includes(d.type) ? "span3" : ""}>
      <span className="lbl">
        {d.label}
        {d.custom && <span className="cf">perso</span>} <Hint text={d.help} />
      </span>
      <FieldInput def={d} value={fieldValue(f, d)} onChange={(v) => setDef(d, v)} />
    </label>
  );
  const cur = steps[step];
  // Les champs venus de « Identité » prennent un intitulé qui parle dans leur étape
  const legend = (g: string) => (g === "Identité" ? (step === 1 ? "Rattachement" : "Technique") : g);
  // Rubriques dans l'ordre de l'étape (ex. le coût avant l'organisation)
  const order = SOLUTION_STEPS[step].groups || [];
  const rank = (g: string) => (order.indexOf(g) < 0 ? 99 : order.indexOf(g));
  const groups = step === 0 ? [["", cur] as [string, FieldDef[]]] : [...new Set(cur.map((d) => d.group || "Autres"))].sort((a, b) => rank(a) - rank(b)).map((g) => [legend(g), cur.filter((d) => (d.group || "Autres") === g)] as [string, FieldDef[]]);

  return (
    <Modal
      wide
      onClose={() => (dirty && eid ? saveClose() : onClose())}
      title={
        <span className="row gap-s">
          {existing ? `Compléter : ${existing.name}` : declarant ? "Déclarer une solution" : "Nouvelle solution"}
          <span className="muted small" style={{ fontWeight: 400 }}>
            Étape {pos + 1} sur {shown.length}
          </span>
        </span>
      }
      footer={
        <>
          <span className="muted small grow">{!eid ? "Seul le nom est obligatoire : remplissez ce que vous savez" : dirty ? "Modifications pas encore enregistrées" : "Tout est enregistré"}</span>
          {pos > 0 && (
            <Btn kind="ghost" icon="ArrowLeft" onClick={() => go(shown[pos - 1].i)}>
              Précédent
            </Btn>
          )}
          {/* Tout est facultatif : on peut terminer à n'importe quelle étape */}
          <Btn kind={isLast || endOfMain ? "primary" : "default"} icon="Check" onClick={finish}>
            Terminer
          </Btn>
          {!isLast && (
            <Btn kind={endOfMain ? "default" : "primary"} icon="ArrowRight" onClick={() => go(shown[pos + 1].i)}>
              {endOfMain ? "Continuer, si je sais" : "Suivant"}
            </Btn>
          )}
        </>
      }
    >
      <div className="wiz-steps" role="tablist">
        {shown.map((s, k) => {
          const p = progress(steps[s.i], f);
          const state = s.i === step ? "on" : p.total && p.done === p.total ? "done" : p.done ? "started" : "";
          return (
            <React.Fragment key={s.i}>
            <button role="tab" aria-selected={s.i === step} className={`wiz-step ${state} ${optional(s.i) ? "opt" : ""}`} onClick={() => go(s.i)}>
              <span className="wiz-n">{state === "done" ? <Icon name="Check" size={12} /> : k + 1}</span>
              <span className="wiz-l">
                {shortLabel(s)}
                <span className="wiz-s">{s.i === step ? "en cours" : s.links ? (linkCount ? `${linkCount} lien${linkCount > 1 ? "s" : ""}` : "facultatif") : !p.total ? "" : p.done === p.total ? "faite" : p.done ? `${p.done} sur ${p.total}` : "facultatif"}</span>
              </span>
            </button>
            </React.Fragment>
          );
        })}
      </div>

      <div className="stack">
        {mOptional.on && optional(step) && (
          <div className="callout small">
            <Icon name="Info" size={15} />
            <div>
              <MsgText text={mOptional.text} />
            </div>
          </div>
        )}
        {mBought.on && declarant && step === 1 && DSI_BOUGHT.includes(f.purchasedBy) && (
          <div className="callout small">
            <Icon name="Info" size={15} />
            <div>
              <MsgText text={mBought.text} vars={{ qui: f.purchasedBy === "La DSI" ? "La DSI a acheté l'outil" : "Vous ne savez pas qui a acheté l'outil" }} />
            </div>
          </div>
        )}
        {mEnd.on && endOfMain && (
          <div className="callout small">
            <Icon name="CircleCheck" size={15} />
            <div>
              <MsgText text={mEnd.text} />
            </div>
          </div>
        )}
        {mIntro.on && step === 0 && !existing && (
          <div className="callout small">
            <Icon name="Info" size={15} />
            <div>
              <b>Recensons ensemble nos outils</b>
              <ol className="expect">
                {mIntro.text
                  .split("\n")
                  .filter((l) => l.trim())
                  .map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
              </ol>
            </div>
          </div>
        )}
        {step === 0 && (
          <div className="form-grid">
            <label className="span3">
              <span className="lbl">
                Nom de la solution * <Hint text={helpFor("application", "name") || ""} />
              </span>
              <input autoFocus={!nameLocked} value={name} disabled={nameLocked} placeholder="ex. Sage Paie, Gescom, SharePoint ADV – factures fournisseurs" onChange={(e) => (setName(e.target.value), setDirty(true))} />
              {nameLocked && <span className="muted small">Le nom ne se change plus après la déclaration : demandez à un administrateur. Un autre nom ou un ancien nom se met dans « Anciens noms ou autres noms ».</span>}
              {similar.length > 0 && (
                <div className="callout warn small mt-s">
                  <Icon name="TriangleAlert" size={15} />
                  <div>
                    Une fiche ressemble déjà à ce nom :{" "}
                    {similar.map((s, i) => (
                      <React.Fragment key={s.id}>
                        {i > 0 && ", "}
                        <button type="button" className="link-plain" onClick={() => (onClose(), openEntity(s.id))}>
                          {s.name}
                        </button>
                      </React.Fragment>
                    ))}
                    . Vérifiez avant d'en créer une nouvelle.
                  </div>
                </div>
              )}
            </label>
          </div>
        )}
        {groups.map(([g, defs]) =>
          step === 0 ? (
            <div key="essentiel" className="form-grid">
              {defs.map(field)}
            </div>
          ) : (
            <fieldset key={g}>
              <legend>{g}</legend>
              <div className="form-grid">{defs.map(field)}</div>
            </fieldset>
          )
        )}
        {SOLUTION_STEPS[step].links && eid && db.entities[eid] && (
          <div className="stack">
            {/* Texte simplifié le 28 décembre : dire clairement que l'étape est facultative */}
            <div className="callout ok">
              <Icon name="Info" />
              <div>
                <b>Étape facultative : vous pouvez la passer.</b> Si vous ne savez pas, cliquez simplement sur « Suivant ». La DSI complétera plus tard.
              </div>
            </div>
            <p className="small">
              <b>À quoi sert cette étape ?</b> À indiquer les autres outils, serveurs ou bases sans lesquels cet outil ne fonctionne pas. Par exemple : « Tableau ne marche pas sans
              Snowflake ».
            </p>
            <ol className="small muted dep-howto">
              <li>Ouvrez la liste « + Ajouter un lien… » et choisissez le type de lien.</li>
              <li>Choisissez l'outil concerné, puis cliquez sur « Lier ». Le lien est enregistré tout de suite.</li>
            </ol>
            <Links e={db.entities[eid]} inForm />
            <p className="muted small">Un serveur manque dans la liste ? Prévenez l'équipe infrastructure.</p>
          </div>
        )}
        {step !== 0 && !cur.length && !SOLUTION_STEPS[step].links && <p className="muted">Rien à renseigner ici pour votre rôle.</p>}
      </div>
    </Modal>
  );
}
