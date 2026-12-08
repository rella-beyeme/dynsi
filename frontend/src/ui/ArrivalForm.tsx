import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { arrivalTasks, profileHandlers, qty } from "../model/infra";
import { deviceKinds } from "../model/catalog";
import { Badge, Btn, EntityPicker, Hint, Icon, Modal } from "./kit";

// =====================================================================
// Nouvelle arrivée, en trois étapes :
// 1. Qui : la personne, son premier jour, son équipe et son site ;
// 2. Profil : le poste, choisi sur des cartes qui montrent ce qu'il déclenche ;
// 3. À préparer : la liste des tâches, le stock disponible et qui s'en occupe,
//    avant d'enregistrer.
// L'origine et l'avancement ne se saisissent plus : l'import Silae et les
// tâches cochées les donnent.
// =====================================================================

export function ArrivalForm({ initial, onClose, onCreated }: { initial?: Record<string, any>; onClose: () => void; onCreated: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const canWrite = useStore((s) => s.canWrite);
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [f, setF] = useState<Record<string, any>>({ ...(initial || {}) });
  const [newProfile, setNewProfile] = useState<null | { name: string; devices: string[]; applications: string[] }>(null);
  const set = (k: string, v: any) => setF((p) => ({ ...p, [k]: v }));
  const profiles = byType(db, "profile");

  const draft: Entity = { id: "arr-draft", type: "arrival", name: name || "La personne", f, createdAt: "", updatedAt: "" } as Entity;
  const tasks = useMemo(() => arrivalTasks(db, draft), [db, f, name]);
  const inStock = (k?: string) =>
    Object.values(db.entities)
      .filter((d) => d.type === "device" && d.f.kind === k && d.f.status === "En stock")
      .reduce((s, d) => s + qty(d), 0);

  const step1ok = !!name.trim() && !!f.startDate;
  const next = () => {
    if (step === 1 && !step1ok) return notify("Indiquez le prénom et le nom, et le premier jour", "err");
    if (step === 2 && !f.profile) return notify("Choisissez le poste (profil), ou créez-en un", "err");
    setStep(step + 1);
  };
  const createProfile = () => {
    if (!newProfile?.name.trim()) return notify("Donnez un nom au poste, ex. « Commercial terrain »", "err");
    const p = upsert({ type: "profile", name: newProfile.name.trim(), f: { devices: newProfile.devices, applications: newProfile.applications } });
    set("profile", p.id);
    setNewProfile(null);
    notify("Profil créé : complétez « Qui s'en occupe » dans sa fiche quand vous aurez le temps");
  };
  const save = () => {
    const a = upsert({ type: "arrival", name: name.trim(), f: { ...f, origin: "Saisie", status: "À préparer" } });
    notify(`Arrivée de ${a.name} enregistrée : ${tasks.length} tâche(s) à suivre`);
    onClose();
    onCreated(a.id);
  };

  const steps = ["Qui", "Profil", "À préparer"];
  return (
    <Modal
      wide
      title={
        <span className="row gap-s">
          Nouvelle arrivée
          <span className="steps">
            {steps.map((s, i) => (
              <button key={s} className={step === i + 1 ? "on" : step > i + 1 ? "done" : ""} onClick={() => (i + 1 < step || (i === 1 && step1ok) || (i === 2 && step1ok && f.profile)) && setStep(i + 1)}>
                {i + 1} · {s}
              </button>
            ))}
          </span>
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <span className="muted small grow">{step === 3 ? `${tasks.length} tâche(s) seront suivies` : ""}</span>
          {step > 1 && (
            <Btn kind="ghost" onClick={() => setStep(step - 1)}>
              Retour
            </Btn>
          )}
          {step < 3 ? (
            <Btn kind="primary" icon="ArrowRight" onClick={next}>
              Suivant
            </Btn>
          ) : (
            <Btn kind="primary" icon="Check" onClick={save}>
              Enregistrer l'arrivée
            </Btn>
          )}
        </>
      }
    >
      {step === 1 && (
        <div className="form-grid">
          <label className="span2">
            <span className="lbl">Prénom et nom *</span>
            <input autoFocus value={name} placeholder="ex. Julie Martin" onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            <span className="lbl">Premier jour *</span>
            <input type="date" value={f.startDate || ""} onChange={(e) => set("startDate", e.target.value || undefined)} />
          </label>
          <label>
            <span className="lbl">Direction / équipe</span>
            <EntityPicker value={f.team} onChange={(v) => set("team", v)} types={["actor"]} kinds={["Direction", "Département", "Équipe", "Service"]} />
          </label>
          <label>
            <span className="lbl">Site</span>
            <EntityPicker value={f.site} onChange={(v) => set("site", v)} types={["site"]} placeholder="Siège, agence…" />
          </label>
          <label>
            <span className="lbl">
              Responsable (manager) <Hint text="Cité dans les demandes envoyées pour préparer l'arrivée." />
            </span>
            <input value={f.manager || ""} placeholder="Prénom et nom" onChange={(e) => set("manager", e.target.value || undefined)} />
          </label>
        </div>
      )}

      {step === 2 && (
        <div className="stack">
          <p className="muted small">Quel poste ? Le profil donne le matériel à fournir et les accès à ouvrir.</p>
          <div className="prof-cards">
            {profiles.map((p) => {
              const hs = profileHandlers(p).filter((h) => h.person);
              return (
                <button key={p.id} className={`prof-card ${f.profile === p.id ? "on" : ""}`} onClick={() => set("profile", p.id)}>
                  <b>{p.name}</b>
                  <span className="muted small">
                    {[(p.f.devices || []).join(", ") || "aucun matériel", ...(p.f.applications || []).map((id: string) => db.entities[id]?.name).filter(Boolean)].join(" · ")}
                  </span>
                  {hs.length > 0 && <span className="muted small">par {[...new Set(hs.map((h) => h.person))].join(", ")}</span>}
                </button>
              );
            })}
            {canWrite("profile") && !newProfile && (
              <button className="prof-card add" onClick={() => setNewProfile({ name: "", devices: ["PC portable"], applications: [] })}>
                <Icon name="Plus" /> Créer un profil
              </button>
            )}
          </div>
          {!profiles.length && !canWrite("profile") && <p className="muted">Aucun profil de poste pour l'instant : demandez au support d'en créer un.</p>}
          {newProfile && (
            <fieldset>
              <legend>Nouveau profil de poste</legend>
              <div className="form-grid">
                <label className="span3">
                  <span className="lbl">Nom du poste *</span>
                  <input autoFocus value={newProfile.name} placeholder="ex. Commercial terrain" onChange={(e) => setNewProfile({ ...newProfile, name: e.target.value })} />
                </label>
                <label className="span3">
                  <span className="lbl">Matériel à fournir</span>
                  <div className="row wrap gap-s">
                    {deviceKinds().map((k) => {
                      const on = newProfile.devices.includes(k);
                      return (
                        <button key={k} type="button" className={`chip ${on ? "on" : ""}`} onClick={() => setNewProfile({ ...newProfile, devices: on ? newProfile.devices.filter((x) => x !== k) : [...newProfile.devices, k] })}>
                          {k}
                        </button>
                      );
                    })}
                  </div>
                </label>
                <label className="span3">
                  <span className="lbl">Accès aux solutions</span>
                  <EntityPicker value={newProfile.applications} onChange={(v) => setNewProfile({ ...newProfile, applications: v || [] })} types={["application"]} multiple />
                </label>
              </div>
              <div className="row gap-s mt-s">
                <Btn small kind="primary" onClick={createProfile}>
                  Créer et choisir ce profil
                </Btn>
                <Btn small kind="ghost" onClick={() => setNewProfile(null)}>
                  Annuler
                </Btn>
              </div>
            </fieldset>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="stack">
          <div className="callout">
            <Icon name="ListChecks" />
            <div className="small">
              <b>{name}</b> arrive le {f.startDate ? new Date(f.startDate).toLocaleDateString("fr-FR") : "—"} comme <b>{db.entities[f.profile]?.name}</b>. Voici ce qui sera à préparer ; chaque demande pourra partir par e-mail vers la bonne personne.
            </div>
          </div>
          <ul className="tasks">
            {tasks.map((t) => {
              const n = t.kind === "device" ? inStock(t.deviceKind) : undefined;
              return (
                <li key={t.key}>
                  <span className="grow">
                    {t.label}
                    <span className="muted small block">{t.handler ? `par ${t.handler}` : "personne à préciser dans le profil"}</span>
                  </span>
                  {n !== undefined && (n > 0 ? <Badge color="#018752">{n} en stock</Badge> : <Badge color="#EF3125">rien en stock</Badge>)}
                </li>
              );
            })}
          </ul>
          <label>
            <span className="lbl">Remarques</span>
            <textarea rows={2} value={f.notes || ""} placeholder="ex. arrive en télétravail la première semaine" onChange={(e) => set("notes", e.target.value || undefined)} />
          </label>
        </div>
      )}
    </Modal>
  );
}
