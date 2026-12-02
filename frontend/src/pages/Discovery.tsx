import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { DiscoveryItem, DiscoveryStatus } from "../model/types";
import { findHost, simulateCollect, suggestMatches } from "../model/discovery";
import { Badge, Btn, Card, Empty, EntityLink, Icon, fmtDate } from "../ui/kit";
import { DEMO } from "../api";

const SIGNAL: Record<string, { label: string; color: string; icon: string }> = {
  orpheline: { label: "Orpheline", color: "#EF3125", icon: "Ghost" },
  "shadow-it": { label: "Shadow IT", color: "#d97706", icon: "EyeOff" },
  obsolète: { label: "Obsolète", color: "#b45309", icon: "CalendarX" },
  inconnu: { label: "Non documenté", color: "#0e7490", icon: "CircleHelp" },
};
const KIND_ICON: Record<string, string> = { vm: "Box", logiciel: "AppWindow", équipement: "Router", flux: "Cable", "traitement-etl": "Workflow" };

export default function Discovery() {
  const db = useStore((s) => s.db);
  const add = useStore((s) => s.addDiscovery);
  const update = useStore((s) => s.updateDiscovery);
  const upsert = useStore((s) => s.upsertEntity);
  const addRel = useStore((s) => s.addRelation);
  const notify = useStore((s) => s.notify);
  const [status, setStatus] = useState<DiscoveryStatus | "all">("À qualifier");
  const [src, setSrc] = useState<string>("");
  const [running, setRunning] = useState<string>();

  const items = db.discovery.filter((d) => (status === "all" || d.status === status) && (!src || d.sourceId === src));
  const counts = (s: DiscoveryStatus) => db.discovery.filter((d) => d.status === s).length;

  const runSource = useStore((s) => s.runSource);
  const run = (id: string) => {
    setRunning(id);
    if (!DEMO) {
      runSource(id)
        .then((n) => notify(n ? `${n} nouvel(s) élément(s) découvert(s)` : "Collecte terminée — rien de nouveau", n ? "ok" : "warn"))
        .catch((e) => notify(e.message, "err"))
        .finally(() => setRunning(undefined));
      return;
    }
    setTimeout(() => {
      const found = simulateCollect(useStore.getState().db, id);
      add(found, id);
      setRunning(undefined);
      notify(found.length ? `${found.length} nouvel(s) élément(s) découvert(s)` : "Collecte terminée — rien de nouveau", found.length ? "ok" : "warn");
    }, 900);
  };

  const create = (it: DiscoveryItem) => {
    let id: string | undefined;
    if (it.kind === "vm" || it.kind === "équipement") {
      // Une sonde remonte aussi la capacité : serveur physique (cœurs, mémoire, disque) ou VM (ressources allouées)
      const cap = (it as any).capacity as { virtual?: boolean; cpuCores?: number; ramGb?: number; diskGb?: number; os?: string } | undefined;
      const physical = cap && cap.virtual === false;
      const capF = cap ? (physical ? { cpuCores: cap.cpuCores, ramGb: cap.ramGb, storageGb: cap.diskGb } : { vcpu: cap.cpuCores, vramGb: cap.ramGb, vdiskGb: cap.diskGb }) : {};
      const e = upsert({ type: "infra", name: it.label, f: { kind: it.kind === "vm" ? (physical ? "Serveur physique" : "Machine virtuelle") : "Équipement réseau", hostname: it.hostname, ip: it.ip, os: cap?.os, status: "Actif", env: "Production", ...capF }, description: it.detail, source: "découverte" });
      id = e.id;
      if (it.kind === "vm" && db.entities["inf-vsphere"]) addRel("hosted_on", e.id, "inf-vsphere");
    } else if (it.kind === "logiciel") {
      const e = upsert({ type: "application", name: it.label, f: { status: it.signal === "shadow-it" ? "En étude" : "En production", hosting: "SaaS", criticality: "Faible", users: it.installs, solutionType: ["Je ne sais pas"] }, description: `${it.detail || ""} — ${it.installs || "?"} poste(s)`, source: "découverte" });
      id = e.id;
    } else {
      let s = findHost(db, it.sourceHost), t = findHost(db, it.targetHost);
      const mk = (h?: string) => (h ? upsert({ type: "infra", name: h.replace(/\.corp\.local|\.dmz\.local/, ""), f: { kind: /\./.test(h) && !/local/.test(h) ? "Service cloud" : "Machine virtuelle", hostname: h, status: "Actif" }, source: "découverte" }) : undefined);
      s = s || mk(it.sourceHost);
      t = t || mk(it.targetHost);
      if (!s || !t) return notify("Source ou destination introuvable", "err");
      const via = it.kind === "traitement-etl" ? Object.values(db.entities).find((e) => e.type === "infra" && /talend|n8n/i.test(it.label) && new RegExp(/talend/i.test(it.label) ? "talend" : "n8n", "i").test(e.name)) : undefined;
      const e = upsert({ type: "flow", name: it.label.replace(/^Job Talend|^Workflow n8n/, "").replace(/[«»]/g, "").trim() || it.label, f: { source: s.id, target: t.id, port: it.port, protocol: it.port === 1433 ? "SQL" : it.port === 445 ? "SMB" : it.port === 443 ? "HTTPS" : undefined, via: via?.id, status: "Actif", qualified: false, data: [], flowType: it.kind === "traitement-etl" ? "Batch / fichier" : undefined }, description: it.detail, source: "découverte" });
      id = e.id;
    }
    update(it.id, { status: "Créé", matchedEntityId: id });
    notify("Ajouté au référentiel — complétez la fiche (propriétaire, criticité)");
  };

  const unhosted = useMemo(
    () => byType(db, "infra").filter((i) => ["Machine virtuelle", "Serveur physique"].includes(i.f.kind) && !db.relations.some((r) => r.kind === "hosted_on" && r.to === i.id && db.entities[r.from]?.type === "application")),
    [db]
  );
  const silentApps = useMemo(() => byType(db, "application").filter((a) => a.f.status !== "Décommissionnée" && !db.relations.some((r) => r.kind === "supports" && r.from === a.id)), [db]);

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Découverte & rapprochement</h1>
          <p className="muted">Les outils déjà en place alimentent la cartographie ; l'humain qualifie. Objectif : faire remonter ce que personne ne connaît plus (VM orphelines, logiciels hors catalogue, flux non documentés).</p>
        </div>
      </div>
      <div className="sources">
        {db.discoverySources.map((s) => (
          <div key={s.id} className={`source ${src === s.id ? "on" : ""} ${s.enabled ? "" : "off"}`} onClick={() => setSrc(src === s.id ? "" : s.id)}>
            <div className="row between">
              <Badge color={s.enabled ? "#018752" : "#94a3b8"}>{s.mode}</Badge>
              <span className="muted small">{db.discovery.filter((d) => d.sourceId === s.id && d.status === "À qualifier").length || ""}</span>
            </div>
            <strong>{s.name}</strong>
            <span className="small muted">{s.feeds}</span>
            {s.note && <span className="small" style={{ color: "#018752" }}>{s.note}</span>}
            <div className="row between mt-s">
              <span className="small muted">{s.lastRun ? `Dernière collecte ${fmtDate(s.lastRun, true)}` : s.enabled ? "Jamais lancée" : "À configurer"}</span>
              {s.enabled && s.mode !== "Fichier" && (
                <Btn small icon={running === s.id ? "LoaderCircle" : "Play"} disabled={!!running} onClick={(e) => (e.stopPropagation(), run(s.id))}>
                  {running === s.id ? "Collecte…" : "Collecter"}
                </Btn>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="grid-disc">
        <div className="stack">
          <div className="toolbar">
            <div className="seg">
              {(["À qualifier", "Rapproché", "Créé", "Ignoré", "all"] as const).map((s) => (
                <button key={s} className={status === s ? "on" : ""} onClick={() => setStatus(s)}>
                  {s === "all" ? "Tous" : s} {s !== "all" && <span className="cnt">{counts(s)}</span>}
                </button>
              ))}
            </div>
            {src && (
              <Btn small kind="ghost" icon="X" onClick={() => setSrc("")}>
                {db.discoverySources.find((s) => s.id === src)?.name}
              </Btn>
            )}
          </div>
          {items.length === 0 && <Empty icon="Radar" title="Rien à qualifier">Lancez une collecte sur une source pour faire remonter de nouveaux éléments.</Empty>}
          {items.map((it) => (
            <DiscCard key={it.id} it={it} onCreate={() => create(it)} />
          ))}
        </div>
        <div className="stack">
          <Card title={<><Icon name="ServerOff" size={16} /> Serveurs sans solution déclarée</>}>
            <p className="muted small">Machines du référentiel qui n'hébergent aucune solution connue : soit un oubli de cartographie, soit un serveur à décommissionner.</p>
            <ul className="linklist">
              {unhosted.map((i) => (
                <li key={i.id}>
                  <EntityLink e={i} />
                  <span className="grow" />
                  <span className="muted small mono">{i.f.ip}</span>
                </li>
              ))}
              {!unhosted.length && <li className="muted">Aucun</li>}
            </ul>
          </Card>
          <Card title={<><Icon name="Unplug" size={16} /> Solutions sans usage métier</>}>
            <p className="muted small">Solutions rattachées à aucun processus : usage inconnu, candidates à la revue.</p>
            <ul className="linklist">
              {silentApps.map((a) => (
                <li key={a.id}>
                  <EntityLink e={a} />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function DiscCard({ it, onCreate }: { it: DiscoveryItem; onCreate: () => void }) {
  const db = useStore((s) => s.db);
  const update = useStore((s) => s.updateDiscovery);
  const notify = useStore((s) => s.notify);
  const sugg = useMemo(() => (it.status === "À qualifier" ? suggestMatches(db, it) : []), [db, it]);
  const sig = it.signal ? SIGNAL[it.signal] : undefined;
  const src = db.discoverySources.find((s) => s.id === it.sourceId);
  return (
    <div className="disc">
      <div className="disc-ic">
        <Icon name={KIND_ICON[it.kind] || "Circle"} size={18} />
      </div>
      <div className="grow">
        <div className="row gap-s wrap">
          <strong>{it.label}</strong>
          {sig && (
            <Badge color={sig.color}>
              <Icon name={sig.icon} size={11} /> {sig.label}
            </Badge>
          )}
          {it.installs !== undefined && <Badge color="#475569">{it.installs} poste(s)</Badge>}
        </div>
        <div className="small muted">
          {src?.name} · {it.kind} {it.hostname && `· ${it.hostname}`} {it.ip && `· ${it.ip}`} {it.lastActivity && `· dernière activité ${fmtDate(it.lastActivity)}`}
        </div>
        {it.detail && <div className="small">{it.detail}</div>}
        {it.status === "À qualifier" ? (
          <div className="disc-actions">
            {sugg.map((s) => (
              <Btn key={s.e.id} small icon="Link" onClick={() => (update(it.id, { status: "Rapproché", matchedEntityId: s.e.id }), notify(`Rapproché de « ${s.e.name} »`))} title={`Similarité ${Math.round(s.score * 100)} %`}>
                Rapprocher de {s.e.name} <span className="muted">{Math.round(s.score * 100)}%</span>
              </Btn>
            ))}
            <Btn small kind="primary" icon="Plus" onClick={onCreate}>
              Créer dans le référentiel
            </Btn>
            <Btn small kind="ghost" icon="EyeOff" onClick={() => update(it.id, { status: "Ignoré" })}>
              Ignorer
            </Btn>
          </div>
        ) : (
          <div className="row gap-s mt-s small">
            <Badge color={it.status === "Ignoré" ? "#94a3b8" : "#018752"}>{it.status}</Badge>
            {it.matchedEntityId && <EntityLink e={db.entities[it.matchedEntityId]} />}
            <button className="linkbtn" onClick={() => update(it.id, { status: "À qualifier", matchedEntityId: undefined })}>
              annuler
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
