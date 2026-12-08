import React, { useEffect, useRef, useState } from "react";
import { useStore } from "../model/store";
import type { Entity } from "../model/types";
import { api, DEMO } from "../api";
import { Btn, EntityPicker, Icon, Modal } from "./kit";
import { go } from "./nav";
import { printLabels } from "./labels";

// =====================================================================
// Menu « ⋯ » d'une fiche (point 42), dans sa fenêtre et sur chaque ligne
// du Référentiel. Chaque entrée n'apparaît qu'à qui en a le droit ; sans
// aucune entrée, le bouton n'apparaît pas. Ouvrir une vue de carte ferme la
// fiche ; la carte propose « Revenir à la fiche ».
// =====================================================================

type Item = { icon: string; label: string; run: () => void; danger?: boolean; title?: string };

export function MoreMenu({ e, onClose, onWatch, small }: { e: Entity; onClose?: () => void; onWatch?: (prompt: string) => void; small?: boolean }) {
  const db = useStore((s) => s.db);
  const role = useStore((s) => s.role)();
  const declarant = role === "declarant";
  const isDsi = useStore((s) => s.isDsi)();
  const scopes = useStore((s) => s.scopes)();
  const canEdit = useStore((s) => s.canEdit);
  const del = useStore((s) => s.deleteEntity);
  const notify = useStore((s) => s.notify);
  const watchMarket = useStore((s) => s.watchMarket);
  const me = useStore((s) => s.username)();
  const [open, setOpen] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [merge, setMerge] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (ev: MouseEvent) => ref.current && !ref.current.contains(ev.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  const canMap = !declarant || !!scopes.cartographie;
  const map = (mode: string) => () => {
    onClose?.();
    go("carto", { mode, focus: e.id, back: e.id });
  };
  const groups: [string, Item[]][] = [];
  const carte: Item[] = [];
  if (canMap && !["risk", "device", "profile", "arrival"].includes(e.type)) carte.push({ icon: "Network", label: "Ses liens", run: map("ecosysteme") });
  if (canMap && ["application", "infra", "site", "vendor"].includes(e.type)) carte.push({ icon: "Zap", label: "Ce qui tombe si elle s'arrête", run: map("impact") });
  if (canMap && ["application", "actor"].includes(e.type)) carte.push({ icon: "Layers", label: "Ce dont elle dépend", run: map("dependances") });
  if (carte.length) groups.push(["Voir sur la carte", carte]);

  const outils: Item[] = [];
  if (e.type === "application" && isDsi)
    outils.push({
      icon: "Compass",
      label: "Veille du marché",
      title: "Chercher les solutions de rechange du marché à partir de la fiche",
      run: async () => {
        notify("Veille du marché en cours…");
        const r = await watchMarket(e.id);
        if (r.ok) notify("Veille du marché ajoutée à la fiche (section Marché)");
        else if (r.prompt && onWatch) onWatch(r.prompt);
        else notify(r.error || "Veille impossible", "warn");
      },
    });
  if (e.type === "device" || (e.type === "infra" && (e.f.hardwareType || e.f.inventoryNumber || e.f.serial)))
    outils.push({ icon: "QrCode", label: "Imprimer l'étiquette QR", run: () => printLabels([e], (sid) => (sid ? db.entities[sid]?.name : undefined)) });
  if (e.type === "arrival") outils.push({ icon: "ListChecks", label: "Suivi de l'arrivée", run: () => (onClose?.(), go("arrivees", { id: e.id })) });
  if (outils.length) groups.push(["Outils", outils]);

  const fiche: Item[] = [
    {
      icon: "Link",
      label: "Copier le lien de la fiche",
      run: () => {
        const url = `${location.origin}${location.pathname}#/referentiel?fiche=${encodeURIComponent(e.id)}`;
        navigator.clipboard?.writeText(url).then(
          () => notify("Lien copié"),
          () => notify(url)
        );
      },
    },
  ];
  if (isDsi && !DEMO && ["application", "infra", "vendor", "data"].includes(e.type)) fiche.push({ icon: "GitMerge", label: "Fusionner avec une autre fiche…", run: () => setMerge(true) });
  const canDelete = canEdit(e) && (!declarant || (e.f.validation === "À valider" && e.f.declaredBy === me));
  if (canDelete) fiche.push({ icon: "Trash2", label: declarant ? "Retirer ma déclaration" : "Supprimer", danger: true, run: () => setConfirmDel(true) });
  groups.push(["Fiche", fiche]);

  return (
    <div className="dropdown" ref={ref} onClick={(ev) => ev.stopPropagation()}>
      <button type="button" className={`icon-btn ${small ? "sm" : ""}`} aria-label="Plus d'actions" title="Plus d'actions" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="Ellipsis" size={small ? 15 : 18} />
      </button>
      {open && (
        <div className="menu more-menu" role="menu">
          {groups.map(([g, items]) => (
            <React.Fragment key={g}>
              <div className="menu-h">{g}</div>
              {items.map((it) => (
                <button key={it.label} role="menuitem" title={it.title} className={it.danger ? "danger" : ""} onClick={() => (setOpen(false), it.run())}>
                  <Icon name={it.icon} size={15} />
                  {it.label}
                </button>
              ))}
            </React.Fragment>
          ))}
        </div>
      )}
      {confirmDel && (
        <Modal
          title={`Supprimer « ${e.name} » ?`}
          onClose={() => setConfirmDel(false)}
          footer={
            <>
              <Btn onClick={() => setConfirmDel(false)}>Annuler</Btn>
              <Btn
                kind="danger"
                icon="Trash2"
                onClick={() => {
                  del(e.id);
                  notify("Fiche supprimée", "warn");
                  setConfirmDel(false);
                  onClose?.();
                }}
              >
                Supprimer
              </Btn>
            </>
          }
        >
          <p>Les liens de cette fiche seront retirés. L'historique est conservé dans le journal d'audit.</p>
        </Modal>
      )}
      {merge && <MergeDialog e={e} onClose={() => setMerge(false)} onDone={onClose} />}
    </div>
  );
}

/** Fusion de deux fiches en doublon (point 26) : la fiche choisie est gardée et reçoit tout le reste. */
function MergeDialog({ e, onClose, onDone }: { e: Entity; onClose: () => void; onDone?: () => void }) {
  const [into, setInto] = useState<string>();
  const [busy, setBusy] = useState(false);
  const db = useStore((s) => s.db);
  const notify = useStore((s) => s.notify);
  const bootstrap = useStore((s) => s.bootstrap);
  return (
    <Modal
      title={`Fusionner « ${e.name} »`}
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn
            kind="primary"
            icon="GitMerge"
            disabled={!into || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.post(`/api/entities/${encodeURIComponent(e.id)}/merge`, { into });
                await bootstrap();
                notify(`« ${e.name} » fusionnée dans « ${db.entities[into!]?.name} »`);
                onClose();
                onDone?.();
              } catch (err: any) {
                notify(err?.message || "Fusion impossible", "err");
                setBusy(false);
              }
            }}
          >
            Fusionner
          </Btn>
        </>
      }
    >
      <p className="muted small">
        Choisissez la fiche à garder. Elle reprend les liens, les utilisateurs et les champs vides de « {e.name} », dont le nom passe dans ses « Autres noms ». « {e.name} » est
        ensuite supprimée ; l'opération est inscrite au journal.
      </p>
      <EntityPicker value={into} onChange={setInto} types={[e.type]} exclude={[e.id]} />
    </Modal>
  );
}
