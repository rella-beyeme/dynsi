import React, { useEffect, useMemo, useState } from "react";
import { unitLabel } from "../model/org";
import { DEMO, api } from "../api";
import { demoPeople, useStore } from "../model/store";
import type { Diagram, DiagramShare } from "../model/types";
import { LEVEL_LABEL, drawsStudio, seesInfra, seesStudio } from "../model/diagrams";
import { Btn, Icon, Modal } from "./kit";

// =====================================================================
// Partage d'un schéma par son propriétaire (lot 3, points 60 à 63, 68) :
// personnes, direction ou département, équipe, ou tout le monde ; en
// consultation ou en modification ; retirable à tout moment ; transfert
// de propriété. Chaque changement passe au journal d'audit (serveur).
// =====================================================================

interface Person {
  username: string;
  name: string;
  infra: boolean;
  studio: boolean;
  draws?: boolean;
}

function usePeople(): Person[] | null {
  const [people, setPeople] = useState<Person[] | null>(null);
  useEffect(() => {
    if (DEMO) {
      setPeople(demoPeople().map((p) => ({ username: p.username, name: p.name, infra: seesInfra(p.role, p.scopes), studio: seesStudio(p.role, p.scopes), draws: drawsStudio(p.role, p.scopes) })));
      return;
    }
    api.get("/api/diagram-people").then(
      (r: any) => setPeople(r),
      () => setPeople([])
    );
  }, []);
  return people;
}

export function ShareModal({ diagram, onClose }: { diagram: Diagram; onClose: () => void }) {
  const db = useStore((s) => s.db);
  const save = useStore((s) => s.setDiagramShares);
  const transfer = useStore((s) => s.transferDiagram);
  const notify = useStore((s) => s.notify);
  const me = useStore((s) => s.diagramMe)();
  const people = usePeople();
  const infra = (diagram.kind || "applicatif") === "infrastructure";
  const [shares, setShares] = useState<DiagramShare[]>(diagram.shares || []);
  const [addKind, setAddKind] = useState<DiagramShare["kind"]>("user");
  const [who, setWho] = useState("");
  const [level, setLevel] = useState<DiagramShare["level"]>("read");
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState("");
  const [confirmTo, setConfirmTo] = useState(false);

  const units = useMemo(
    () =>
      Object.values(db.entities)
        .filter((e) => e.type === "actor" && ["Direction", "Département", "Équipe", "Service"].includes(e.f.kind) && !e.f.archived)
        .sort((a, b) => a.name.localeCompare(b.name, "fr")),
    [db.entities]
  );
  const label = (s: DiagramShare) =>
    s.kind === "everyone" ? "Tout le monde" : s.kind === "unit" ? `${db.entities[s.principal]?.name || s.principal} (${String(db.entities[s.principal] ? unitLabel(db.entities, db.entities[s.principal]) || "unité" : "unité").toLowerCase()})` : people?.find((p) => p.username === s.principal)?.name || s.principal;
  const icon = (s: DiagramShare) => (s.kind === "everyone" ? "Globe" : s.kind === "unit" ? "Building2" : "User");
  const key = (s: DiagramShare) => `${s.kind}:${s.principal}`;

  const candidates = (people || []).filter((p) => p.username !== me && p.studio && !shares.some((s) => s.kind === "user" && s.principal === p.username));
  const add = () => {
    const principal = addKind === "everyone" ? "" : who;
    if (addKind !== "everyone" && !principal) return;
    const s: DiagramShare = { kind: addKind, principal, level };
    setShares((cur) => [...cur.filter((x) => key(x) !== key(s)), s]);
    setWho("");
  };
  const apply = async () => {
    setBusy(true);
    const ok = await save(diagram.id, shares);
    setBusy(false);
    if (ok) {
      notify(shares.length ? "Partages enregistrés" : "Le schéma est de nouveau privé");
      onClose();
    }
  };
  const owners = (people || []).filter((p) => p.username !== me && (p.draws ?? p.studio) && (!infra || p.infra));
  const doTransfer = async () => {
    const p = owners.find((x) => x.username === to);
    if (!p) return;
    setBusy(true);
    const ok = await transfer(diagram.id, p.username, p.name);
    setBusy(false);
    if (ok) {
      notify(`${p.name} est maintenant propriétaire du schéma`);
      onClose();
    }
  };
  const dirty = JSON.stringify(shares) !== JSON.stringify(diagram.shares || []);

  return (
    <Modal title={`Partager « ${diagram.name} »`} onClose={onClose} wide>
      <div className="stack">
        {infra && (
          <div className="callout">
            <Icon name="ShieldCheck" />
            <div>Schéma d'infrastructure : seules les personnes qui ont accès à la page Infrastructure peuvent le voir, même partagé à une direction ou à tout le monde.</div>
          </div>
        )}
        <div>
          <div className="group-t">Qui y a accès</div>
          <ul className="share-list">
            <li>
              <Icon name="Crown" size={15} />
              <span className="grow">
                {diagram.ownerName || me} <span className="muted small">· propriétaire</span>
              </span>
            </li>
            {shares.map((s) => (
              <li key={key(s)}>
                <Icon name={icon(s)} size={15} />
                <span className="grow">{label(s)}</span>
                <select aria-label={`Droit de ${label(s)}`} value={s.level} onChange={(e) => setShares((cur) => cur.map((x) => (key(x) === key(s) ? { ...x, level: e.target.value as DiagramShare["level"] } : x)))}>
                  <option value="read">{LEVEL_LABEL.read}</option>
                  <option value="write">{LEVEL_LABEL.write}</option>
                </select>
                <button className="icon-btn sm" title="Retirer ce partage" aria-label={`Retirer le partage de ${label(s)}`} onClick={() => setShares((cur) => cur.filter((x) => key(x) !== key(s)))}>
                  <Icon name="X" size={13} />
                </button>
              </li>
            ))}
            {!shares.length && <li className="muted small">Privé : vous seul le voyez.</li>}
          </ul>
        </div>
        <div>
          <div className="group-t">Ajouter</div>
          <div className="row gap-s wrap">
            <select aria-label="Partager avec" value={addKind} onChange={(e) => (setAddKind(e.target.value as DiagramShare["kind"]), setWho(""))}>
              <option value="user">Une personne</option>
              <option value="unit">Une direction, un département ou une équipe</option>
              <option value="everyone">Tout le monde</option>
            </select>
            {addKind === "user" && (
              <select aria-label="Personne" value={who} onChange={(e) => setWho(e.target.value)} className="grow">
                <option value="">{people === null ? "Chargement…" : "Choisir une personne"}</option>
                {candidates.map((p) => (
                  <option key={p.username} value={p.username} disabled={infra && !p.infra}>
                    {p.name}
                    {infra && !p.infra ? " (pas d'accès à l'Infrastructure)" : ""}
                  </option>
                ))}
              </select>
            )}
            {addKind === "unit" && (
              <select aria-label="Direction, département ou équipe" value={who} onChange={(e) => setWho(e.target.value)} className="grow">
                <option value="">Choisir</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({String(u.f.kind).toLowerCase()})
                  </option>
                ))}
              </select>
            )}
            <select aria-label="Droit" value={level} onChange={(e) => setLevel(e.target.value as DiagramShare["level"])}>
              <option value="read">{LEVEL_LABEL.read}</option>
              <option value="write">{LEVEL_LABEL.write}</option>
            </select>
            <Btn icon="Plus" onClick={add} disabled={addKind !== "everyone" && !who}>
              Ajouter
            </Btn>
          </div>
          <p className="muted small">Une direction comprend ses départements. « Modifier » reste une consultation pour les personnes qui ne dessinent pas de schéma.</p>
        </div>
        <div className="row gap-s" style={{ justifyContent: "flex-end" }}>
          <Btn onClick={onClose}>Fermer</Btn>
          <Btn kind="primary" icon="Check" onClick={apply} disabled={busy || !dirty}>
            Enregistrer les partages
          </Btn>
        </div>
        <details className="transfer">
          <summary>Transférer la propriété</summary>
          <div className="stack-s mt-s">
            <p className="muted small">Le nouveau propriétaire pourra le partager, le transférer et le supprimer. Vous n'y aurez plus accès, sauf s'il vous le partage.</p>
            <div className="row gap-s">
              <select aria-label="Nouveau propriétaire" value={to} onChange={(e) => (setTo(e.target.value), setConfirmTo(false))} className="grow">
                <option value="">Choisir le nouveau propriétaire</option>
                {owners.map((p) => (
                  <option key={p.username} value={p.username}>
                    {p.name}
                  </option>
                ))}
              </select>
              <Btn kind={confirmTo ? "danger" : undefined} icon="UserCheck" disabled={!to || busy} onClick={() => (confirmTo ? doTransfer() : setConfirmTo(true))}>
                {confirmTo ? "Confirmer le transfert" : "Transférer"}
              </Btn>
            </div>
          </div>
        </details>
      </div>
    </Modal>
  );
}
