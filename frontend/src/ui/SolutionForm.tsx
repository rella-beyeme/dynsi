import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { DB, Entity, FieldDef } from "../model/types";
import { fieldVisible, fieldsFor } from "../model/schema";
import { Btn, FieldInput, Hint, Icon, Modal, openEntity } from "./kit";

// =====================================================================
// Déclarer ou compléter une solution, étape par étape.
// - Étape 1 « L'essentiel » : seuls le nom, les types et la direction sont
//   obligatoires ; la fiche est créée en la quittant.
// - Chaque « Suivant » enregistre l'étape si quelque chose a changé ;
//   « Enregistrer et fermer » permet de finir plus tard.
// - « Compléter » rouvre à la première étape pas finie.
// =====================================================================

type Step = { label: string; short: string; groups?: string[]; keys?: string[]; rest?: boolean };
export const SOLUTION_STEPS: Step[] = [
  { label: "L'essentiel", short: "L'essentiel", keys: ["solutionType", "ownerService", "businessPurpose", "editor", "status"] },
  { label: "Qui l'utilise", short: "Qui l'utilise", groups: ["Organisation"], keys: ["parentSolution"] },
  { label: "Coûts et licences", short: "Coûts, licences", groups: ["Coût", "Licences", "Contrat"] },
  { label: "Hébergement, PRA et dépendance", short: "Hébergement, PRA", groups: ["Hébergement & PRA", "Dépendance"], keys: ["technology"] },
  { label: "Marché et reprise", short: "Marché, reprise", groups: ["Marché", "Reprise"] },
  { label: "Sécurité, cycle de vie et liens", short: "Sécurité, liens", groups: ["Sécurité", "Cycle de vie", "Liens"], rest: true },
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
  const all = fieldsFor("application", db.customFields.application).filter((d) => !d.hidden && !(declarant && d.dsiOnly));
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
  const [f, setF] = useState<Record<string, any>>(() => ({ status: "En production", ...(existing?.f || initial || {}) }));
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
      .filter((a) => {
        const m = norm(a.name);
        if (m === n || (m.length >= 3 && (m.includes(n) || n.includes(m)))) return true;
        // Tous les mots du nom le plus court se retrouvent dans l'autre (« Sage Paie » / « Sage 100 Paie »)
        const [short, long] = n.length <= m.length ? [n, m] : [m, n];
        const words = short.split(" ").filter((w) => w.length >= 3);
        return words.length >= 2 && words.every((w) => long.split(" ").includes(w));
      })
      .slice(0, 3);
  }, [name, db, eid]);

  /** Enregistre si besoin ; renvoie false si l'étape 1 n'est pas complète */
  const persist = (): boolean => {
    const missing = [!name.trim() && "le nom", empty(f.solutionType) && "les types de solution", empty(f.ownerService) && "la direction propriétaire"].filter(Boolean);
    if (missing.length) {
      notify(`À renseigner pour enregistrer : ${missing.join(", ")}`, "err");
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
    if (!persist()) return;
    notify("Fiche terminée, merci");
    onClose();
  };

  const field = (d: FieldDef) => (
    <label key={d.key} className={d.type === "textarea" || d.type === "refs" || d.type === "multiselect" || d.type === "alternatives" ? "span3" : ""}>
      <span className="lbl">
        {d.label}
        {(d.key === "solutionType" || d.key === "ownerService") && " *"}
        {d.custom && <span className="cf">perso</span>} <Hint text={d.help} />
      </span>
      <FieldInput def={d} value={f[d.key]} onChange={(v) => set(d.key, v)} />
    </label>
  );
  const cur = steps[step];
  // Les champs venus de « Identité » prennent un intitulé qui parle dans leur étape
  const legend = (g: string) => (g === "Identité" ? (step === 1 ? "Rattachement" : "Technique") : g);
  const groups = step === 0 ? [["", cur] as [string, FieldDef[]]] : [...new Set(cur.map((d) => d.group || "Autres"))].map((g) => [legend(g), cur.filter((d) => (d.group || "Autres") === g)] as [string, FieldDef[]]);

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
          <span className="muted small grow">{!eid ? "La fiche est créée en quittant cette étape" : dirty ? "Modifications pas encore enregistrées" : "Tout est enregistré"}</span>
          {pos > 0 && (
            <Btn kind="ghost" icon="ArrowLeft" onClick={() => go(shown[pos - 1].i)}>
              Précédent
            </Btn>
          )}
          <Btn onClick={saveClose}>Enregistrer et fermer</Btn>
          {isLast ? (
            <Btn kind="primary" icon="Check" onClick={finish}>
              Terminer
            </Btn>
          ) : (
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
                <span className="wiz-s">{s.i === step ? "en cours" : !p.total ? "" : p.done === p.total ? "faite" : p.done ? `${p.done} sur ${p.total}` : "à faire"}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="stack">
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
