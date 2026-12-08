import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { DB, Entity, FieldDef } from "../model/types";
import { fieldVisible, fieldsFor } from "../model/schema";
import { Btn, FieldInput, Hint, Icon, Modal, openEntity } from "./kit";

// =====================================================================
// Déclarer ou compléter une solution, étape par étape.
// - Étape 1 « L'essentiel » : seul le nom est obligatoire (8 décembre) ;
//   la fiche est créée en la quittant ; tout le reste est facultatif.
// - Chaque « Suivant » enregistre l'étape si quelque chose a changé ;
//   « Enregistrer et fermer » permet de finir plus tard.
// - « Compléter » rouvre à la première étape pas finie.
// =====================================================================

type Step = { label: string; short: string; groups?: string[]; keys?: string[]; rest?: boolean };
/** Étapes (8 décembre) : l'essentiel, puis ce que Rémi demande en priorité (coût, solution de rechange). Rien d'obligatoire sauf le nom. */
export const SOLUTION_STEPS: Step[] = [
  { label: "L'essentiel", short: "L'essentiel", groups: ["L'essentiel"], keys: ["solutionType", "editor", "otherNames", "businessPurpose", "ownerService", "userServices", "allCompany", "status", "plannedGoLive", "hostedApps"] },
  { label: "Coût et engagement", short: "Coût", groups: ["Coût", "Coût détaillé (DSI)", "Contrat", "Organisation"] },
  { label: "Solution de rechange et dépendance", short: "Rechange, dépendance", groups: ["Marché", "Dépendance"] },
  { label: "Hébergement et PRA", short: "Hébergement, PRA", groups: ["Hébergement & PRA"], keys: ["technology"] },
  { label: "Reprise", short: "Reprise", groups: ["Reprise"] },
  { label: "Sécurité, licences et liens", short: "Sécurité, liens", groups: ["Sécurité", "Cycle de vie", "Liens", "Licences et utilisateurs"], keys: ["parentSolution"], rest: true },
];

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
  const all = fieldsFor("application", db.customFields.application)
    .filter((d) => !d.hidden && !(declarant && d.dsiOnly))
    // Valeurs réservées à la DSI (statut « En projet ») retirées pour le déclarant
    .map((d) => (declarant && d.dsiValues ? { ...d, options: d.options?.filter((o) => !d.dsiValues!.includes(o)) } : d));
  const taken = new Set<string>();
  const out = SOLUTION_STEPS.map((s) => {
    const list = all.filter((d) => (s.keys || []).includes(d.key) || (s.groups || []).includes(d.group || ""));
    list.forEach((d) => taken.add(d.key));
    return list;
  });
  // Ce qui n'est rangé nulle part (champs personnalisés, rubriques ajoutées) va à la dernière étape
  const last = SOLUTION_STEPS.findIndex((s) => s.rest);
  out[last] = [...out[last], ...all.filter((d) => !taken.has(d.key) && d.group !== "Identité")];
  return out.map((list) => list.filter((d) => fieldVisible(d, f)));
}

/** Avancement d'une étape : champs remplis sur champs visibles */
const progress = (defs: FieldDef[], f: Record<string, any>) => ({ done: defs.filter((d) => !empty(f[d.key])).length, total: defs.length });

/** Première étape pas finie d'une fiche (pour « Compléter ») */
export function firstIncompleteStep(db: DB, e: Entity, declarant: boolean): number {
  const steps = stepFields(db, declarant, e.f || {});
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
  const declarant = useStore((s) => s.role)() === "declarant";
  const existing = id ? db.entities[id] : undefined;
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

  const steps = useMemo(() => stepFields(db, declarant, f), [db.customFields, declarant, f]);
  // Une étape sans aucun champ pour ce rôle n'est pas proposée
  const shown = SOLUTION_STEPS.map((s, i) => ({ ...s, i })).filter((s) => s.i === 0 || steps[s.i].length > 0);
  const pos = shown.findIndex((s) => s.i === step);
  const isLast = pos === shown.length - 1;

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
      const saved = upsert({ ...(base || { type: "application" as const }), name: name.trim(), description: undefined, f: clean });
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
    <label key={d.key} className={d.type === "textarea" || d.type === "refs" || d.type === "multiselect" || d.type === "alternatives" || d.type === "applist" ? "span3" : ""}>
      <span className="lbl">
        {d.label}
        {d.custom && <span className="cf">perso</span>} <Hint text={d.help} />
      </span>
      <FieldInput def={d} value={f[d.key]} onChange={(v) => set(d.key, v)} />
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
          <Btn kind={isLast ? "primary" : "default"} icon="Check" onClick={finish}>
            Terminer
          </Btn>
          {!isLast && (
            <Btn kind="primary" icon="ArrowRight" onClick={() => go(shown[pos + 1].i)}>
              Suivant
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
            <button key={s.i} role="tab" aria-selected={s.i === step} className={`wiz-step ${state}`} onClick={() => go(s.i)}>
              <span className="wiz-n">{state === "done" ? <Icon name="Check" size={12} /> : k + 1}</span>
              <span className="wiz-l">
                {s.short}
                <span className="wiz-s">{s.i === step ? "en cours" : !p.total ? "" : p.done === p.total ? "faite" : p.done ? `${p.done} sur ${p.total}` : "facultatif"}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="stack">
        {step === 0 && !existing && (
          <div className="callout small">
            <Icon name="Info" size={15} />
            <div>
              Déclarez les outils que votre service utilise, y compris ceux adoptés sans la DSI (ex. Gamma, un ChatGPT d'équipe, SystemPay). Pas les petits
              outils personnels, ni les projets pas encore en service : la DSI les ajoutera à leur mise en service. Remplissez ce que vous savez, la DSI complétera.
            </div>
          </div>
        )}
        {step === 0 && (
          <div className="form-grid">
            <label className="span3">
              <span className="lbl">
                Nom de la solution * <Hint text="Le nom que tout le monde utilise. Ex. « Sage Paie », « Esker », « Fichier de suivi des livraisons »." />
              </span>
              <input autoFocus value={name} placeholder="ex. Sage Paie" onChange={(e) => (setName(e.target.value), setDirty(true))} />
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
        {step !== 0 && !cur.length && <p className="muted">Rien à renseigner ici pour votre rôle.</p>}
      </div>
    </Modal>
  );
}
