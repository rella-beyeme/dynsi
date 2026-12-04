import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { arrivalStatus, arrivalTasks, profileForJob, profileHandlers, qty, type ArrivalTask } from "../model/infra";
import { parseCSV } from "../model/discovery";
import { Badge, Bar, Btn, Card, Empty, EntityLink, Icon, Modal, Stat, fmtDate, openEntity } from "../ui/kit";
import { go } from "../ui/nav";

// =====================================================================
// Arrivées : une personne arrive, son profil de poste donne le matériel
// et les accès à préparer ; le stock est décompté et chaque demande part
// vers la bonne personne (ex. le téléphone vers Céline).
// L'import Silae passe aujourd'hui par un export CSV ; la connexion directe
// à Silae viendra quand l'accès à son API sera ouvert.
// =====================================================================

const STATUS_COLOR: Record<string, string> = { "À préparer": "#64748b", "En cours": "#d97706", Prêt: "#018752", Arrivé: "#1d4ed8", Annulé: "#94a3b8" };

export default function Arrivals() {
  const db = useStore((s) => s.db);
  const canWrite = useStore((s) => s.canWrite);
  const params = Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] || ""));
  const [sel, setSel] = useState<string | undefined>(params.id);
  const [showDone, setShowDone] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const arrivals = byType(db, "arrival").sort((a, b) => String(a.f.startDate || "9999").localeCompare(String(b.f.startDate || "9999")));
  const profiles = byType(db, "profile");
  const list = arrivals.filter((a) => showDone || !["Arrivé", "Annulé"].includes(a.f.status));
  const current = sel ? db.entities[sel] : undefined;
  const soon = arrivals.filter((a) => a.f.startDate && !["Arrivé", "Annulé"].includes(a.f.status) && new Date(a.f.startDate).getTime() - Date.now() < 14 * 864e5);
  const late = soon.filter((a) => arrivalTasks(db, a).some((t) => !t.done));

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Arrivées</h1>
          <p className="muted">Pour chaque arrivée, le profil de poste donne le matériel et les accès à préparer. Le stock est décompté et chaque demande part vers la personne qui s'en occupe.</p>
        </div>
        {canWrite("arrival") && (
          <div className="row gap-s">
            <Btn icon="Upload" onClick={() => setImportOpen(true)}>
              Importer depuis Silae
            </Btn>
            <Btn kind="primary" icon="UserPlus" onClick={() => (window as any).__create("arrival", { status: "À préparer", origin: "Saisie" })}>
              Nouvelle arrivée
            </Btn>
          </div>
        )}
      </div>

      <div className="stats">
        <Stat label="Arrivées à préparer" value={arrivals.filter((a) => !["Arrivé", "Annulé"].includes(a.f.status)).length} sub={`${arrivals.length} au total`} icon="UserPlus" tone="#0f172a" />
        <Stat label="Dans les 15 jours" value={soon.length} sub={late.length ? `${late.length} pas encore prête(s)` : "tout est prêt"} icon="CalendarX" tone={late.length ? "#EF3125" : undefined} />
        <Stat label="Profils de poste" value={profiles.length} sub="matériel et accès type" icon="IdCard" />
      </div>

      <div className="grid-2 arr-grid">
        <Card
          title="Arrivées"
          actions={
            <label className="switch small">
              <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
              <span />
              Voir les arrivées passées
            </label>
          }
        >
          {list.length === 0 ? (
            <Empty icon="UserPlus" title="Aucune arrivée en cours">
              Créez une arrivée, ou importez l'export des entrées de Silae.
            </Empty>
          ) : (
            <ul className="arr-list">
              {list.map((a) => {
                const t = arrivalTasks(db, a);
                const done = t.filter((x) => x.done).length;
                return (
                  <li key={a.id} className={sel === a.id ? "on" : ""} onClick={() => setSel(a.id)}>
                    <div className="grow">
                      <div className="row gap-s">
                        <b>{a.name}</b>
                        <Badge color={STATUS_COLOR[arrivalStatus(db, a)] || "#64748b"}>{arrivalStatus(db, a)}</Badge>
                      </div>
                      <div className="muted small">
                        {a.f.startDate ? `arrive le ${fmtDate(a.f.startDate)}` : "date à préciser"} · {db.entities[a.f.profile]?.name || <span style={{ color: "#EF3125" }}>profil à choisir</span>}
                        {a.f.site && db.entities[a.f.site] ? ` · ${db.entities[a.f.site].name}` : ""}
                      </div>
                    </div>
                    <div style={{ width: 90 }}>
                      <Bar value={t.length ? (done / t.length) * 100 : 0} color={done === t.length && t.length ? "#018752" : "#d97706"} />
                      <div className="muted small">
                        {done}/{t.length} tâches
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {(
          <Card title="Profils de poste" actions={canWrite("profile") ? <Btn small icon="Plus" onClick={() => (window as any).__create("profile", { devices: ["PC portable"] })}>Profil</Btn> : undefined}>
            <p className="muted small">Un profil décrit ce qu'il faut à une personne qui arrive : matériel, accès aux solutions, et qui s'en occupe. Cliquez sur une arrivée pour suivre sa préparation.</p>
            <ul className="linklist">
              {profiles.map((p) => (
                <li key={p.id}>
                  <EntityLink e={p} />
                  <span className="grow" />
                  <span className="muted small">
                    {(p.f.devices || []).join(", ") || "aucun matériel"} · {(p.f.applications || []).length} accès
                    {profileHandlers(p).some((h) => h.person) ? ` · par ${[...new Set(profileHandlers(p).filter((h) => h.person).map((h) => h.person))].join(", ")}` : " · qui s'en occupe : à préciser"}
                  </span>
                </li>
              ))}
            </ul>
            {!profiles.length && <p className="muted small">Aucun profil : commencez par « Commercial terrain », « Comptable », « Chauffeur »…</p>}
          </Card>
        )}
      </div>
      {current?.type === "arrival" && <ArrivalDetail a={current} onClose={() => setSel(undefined)} />}
      {importOpen && <SilaeImport onClose={() => setImportOpen(false)} />}
    </div>
  );
}

/** Préparation d'une arrivée, dans une fenêtre au centre */
function ArrivalDetail({ a, onClose }: { a: Entity; onClose: () => void }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const notify = useStore((s) => s.notify);
  const writable = useStore((s) => s.canEdit(a));
  const tasks = arrivalTasks(db, a);
  const profile = db.entities[a.f.profile];

  const setDone = (keys: string[], add: boolean) => {
    const cur = new Set<string>(a.f.done || []);
    for (const k of keys) add ? cur.add(k) : cur.delete(k);
    const next: Record<string, any> = { ...a.f, done: [...cur] };
    const all = arrivalTasks(db, { ...a, f: next });
    const allDone = all.length > 0 && all.every((t) => t.done || cur.has(t.key));
    if (!["Arrivé", "Annulé"].includes(a.f.status)) next.status = allDone ? "Prêt" : cur.size ? "En cours" : a.f.status || "À préparer";
    upsert({ ...a, f: next });
  };

  /** Remet un matériel du stock à la personne : un lot est décompté, un matériel unique est attribué. */
  const give = (t: ArrivalTask, deviceId: string) => {
    const d = db.entities[deviceId];
    if (!d) return;
    const assigned = { status: "Attribué", assignedTo: a.name, assignedArrival: a.id, site: a.f.site || d.f.site };
    if (qty(d) > 1) {
      upsert({ ...d, f: { ...d.f, quantity: qty(d) - 1 } });
      upsert({ type: "device", name: `${d.f.kind} – ${a.name}`, f: { kind: d.f.kind, model: d.f.model, ...assigned, quantity: 1 } });
    } else upsert({ ...d, f: { ...d.f, ...assigned } });
    setDone([t.key], true);
    notify(`${t.deviceKind} remis à ${a.name} : stock mis à jour`);
  };

  const mail = (t: ArrivalTask) => {
    const subject = `[Arrivée] ${a.name}${a.f.startDate ? ` le ${fmtDate(a.f.startDate)}` : ""} : ${t.label.replace(/^Fournir : /, "")}`;
    const body = `Bonjour${t.handler ? " " + t.handler : ""},\n\n${a.name} arrive${a.f.startDate ? ` le ${fmtDate(a.f.startDate)}` : ""}${profile ? ` (profil « ${profile.name} »)` : ""}${a.f.site && db.entities[a.f.site] ? `, sur le site de ${db.entities[a.f.site].name}` : ""}.\n\nMerci de prévoir : ${t.label.replace(/^Fournir : /, "")}.\n${a.f.manager ? `\nResponsable : ${a.f.manager}\n` : ""}\nMerci,\n${db.currentUser}`;
    location.href = `mailto:${t.email || ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const groups: [string, ArrivalTask[]][] = [
    ["Matériel", tasks.filter((t) => t.kind === "device")],
    ["Comptes et accès", tasks.filter((t) => t.kind === "account" || t.kind === "access")],
    ["Autres", tasks.filter((t) => t.kind === "other")],
  ];
  return (
    <Modal
      wide
      onClose={onClose}
      title={
        <span className="row gap-s">
          <Icon name="UserPlus" size={16} /> {a.name} <Badge color={STATUS_COLOR[arrivalStatus(db, a)] || "#64748b"}>{arrivalStatus(db, a)}</Badge>
        </span>
      }
      footer={
        <>
          <Btn icon="PanelRightOpen" onClick={() => openEntity(a.id)} title="Modifier la personne, la date, le profil…">
            Ouvrir la fiche
          </Btn>
          <span className="grow" />
          {writable && !["Arrivé", "Annulé"].includes(a.f.status) && (
            <>
              <Btn kind="ghost" onClick={() => upsert({ ...a, f: { ...a.f, status: "Annulé" } })}>
                Annuler l'arrivée
              </Btn>
              <Btn kind="primary" icon="CircleCheck" onClick={() => upsert({ ...a, f: { ...a.f, status: "Arrivé" } })}>
                Marquer comme arrivé
              </Btn>
            </>
          )}
          <Btn onClick={onClose}>Fermer</Btn>
        </>
      }
    >
      <div className="muted small mb">
        {a.f.startDate ? `Arrive le ${fmtDate(a.f.startDate)}` : "Date à préciser"}
        {profile ? <> · profil <EntityLink e={profile} /></> : " · aucun profil : ouvrez la fiche pour en choisir un"}
        {a.f.team && db.entities[a.f.team] ? ` · ${db.entities[a.f.team].name}` : ""}
        {a.f.origin === "Import Silae" ? " · importée de Silae" : ""}
        {a.f.manager ? ` · manager : ${a.f.manager}` : ""}
      </div>
      {a.f.notes && <div className="callout mb small"><Icon name="Info" size={15} /> {a.f.notes}</div>}
      {groups.map(([g, ts]) =>
        ts.length ? (
          <div key={g} className="mb">
            <div className="group-t">{g}</div>
            <ul className="tasks">
              {ts.map((t) => (
                <TaskRow key={t.key} t={t} a={a} writable={writable} onDone={(v) => setDone([t.key], v)} onGive={(id) => give(t, id)} onMail={() => mail(t)} />
              ))}
            </ul>
          </div>
        ) : null
      )}
      {!tasks.length && <p className="muted">Choisissez un profil de poste dans la fiche de l'arrivée pour obtenir la liste des tâches.</p>}
    </Modal>
  );
}

function TaskRow({ t, a, writable, onDone, onGive, onMail }: { t: ArrivalTask; a: Entity; writable: boolean; onDone: (v: boolean) => void; onGive: (id: string) => void; onMail: () => void }) {
  const db = useStore((s) => s.db);
  const [pick, setPick] = useState("");
  const avail = useMemo(
    () =>
      t.kind === "device"
        ? Object.values(db.entities)
            .filter((d) => d.type === "device" && d.f.kind === t.deviceKind && d.f.status === "En stock")
            .sort((x, y) => Number(y.f.site === a.f.site) - Number(x.f.site === a.f.site))
        : [],
    [db, t.kind, t.deviceKind, a.f.site]
  );
  return (
    <li className={t.done ? "done" : ""}>
      <label className="row gap-s grow">
        <input type="checkbox" checked={t.done} disabled={!writable || !!t.device} onChange={(e) => onDone(e.target.checked)} />
        <span className="grow">
          {t.label}
          <span className="muted small block">
            {t.device ? (
              <>
                remis : <EntityLink e={t.device} />
              </>
            ) : t.handler ? (
              `par ${t.handler}`
            ) : (
              "responsable à préciser dans le profil"
            )}
          </span>
        </span>
      </label>
      {writable && !t.done && t.kind === "device" && (
        <span className="row gap-s">
          <select value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{avail.length ? `Prendre dans le stock (${avail.reduce((s, d) => s + qty(d), 0)})` : "Rien en stock"}</option>
            {avail.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {qty(d) > 1 ? ` (${qty(d)})` : ""}
                {d.f.site && db.entities[d.f.site] ? ` · ${db.entities[d.f.site].name}` : ""}
              </option>
            ))}
          </select>
          <Btn small disabled={!pick} onClick={() => (onGive(pick), setPick(""))}>
            Remettre
          </Btn>
        </span>
      )}
      {writable && !t.done && (
        <button className="icon-btn sm" title={`Envoyer la demande${t.handler ? " à " + t.handler : ""}`} onClick={onMail}>
          <Icon name="Mail" size={14} />
        </button>
      )}
    </li>
  );
}

/** Import de l'export des entrées Silae (CSV) : profil reconnu d'après l'emploi. */
function SilaeImport({ onClose }: { onClose: () => void }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const log = useStore((s) => s.log);
  const notify = useStore((s) => s.notify);
  const [text, setText] = useState("Nom;Prénom;Date d'entrée;Emploi;Établissement\nMartin;Julie;2027-01-05;Commercial terrain;Narbonne\nGarcia;Hugo;2027-01-12;Comptable;Siège");
  const parsed = useMemo(() => parseCSV(text), [text]);
  const col = (re: RegExp) => parsed.headers.find((h) => re.test(h.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")));
  const cNom = col(/^nom/), cPre = col(/prenom/), cDate = col(/date|entree/), cJob = col(/emploi|poste|fonction/), cSite = col(/etabl|site|agence/);
  const sites = byType(db, "site");
  const toIso = (v?: string) => {
    if (!v) return undefined;
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v.trim());
    return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : undefined;
  };
  const rows = parsed.rows
    .map((r) => {
      const name = [cPre && r[cPre], cNom && r[cNom]].filter(Boolean).join(" ").trim();
      const job = cJob ? r[cJob] : undefined;
      const siteName = cSite ? r[cSite] : undefined;
      const site = siteName ? sites.find((s) => s.name.toLowerCase().includes(siteName.toLowerCase())) : undefined;
      const exists = Object.values(db.entities).some((e) => e.type === "arrival" && e.name.toLowerCase() === name.toLowerCase() && e.f.startDate === toIso(cDate ? r[cDate] : undefined));
      return { name, date: toIso(cDate ? r[cDate] : undefined), job, profile: profileForJob(db, job), site, exists };
    })
    .filter((r) => r.name);
  const run = () => {
    let n = 0;
    for (const r of rows.filter((x) => !x.exists)) {
      upsert({ type: "arrival", name: r.name, source: "import", f: { startDate: r.date, job: r.job, profile: r.profile?.id, site: r.site?.id, origin: "Import Silae", status: "À préparer" } }, { silent: true });
      n++;
    }
    log({ action: "import", target: "Arrivées importées de Silae", detail: `${n} arrivée(s)` });
    notify(`${n} arrivée(s) importée(s)${rows.some((r) => !r.profile) ? " : choisissez le profil de celles qui n'en ont pas" : ""}`);
    onClose();
  };
  return (
    <Modal
      wide
      title="Importer les arrivées depuis Silae"
      onClose={onClose}
      footer={
        <>
          <span className="muted small grow">Les arrivées déjà présentes (même nom, même date) ne sont pas recréées.</span>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Upload" disabled={!rows.filter((r) => !r.exists).length} onClick={run}>
            Importer {rows.filter((r) => !r.exists).length} arrivée(s)
          </Btn>
        </>
      }
    >
      <div className="stack">
        <p className="muted small">Dans Silae, exportez la liste des entrées à venir en CSV (nom, prénom, date d'entrée, emploi, établissement), puis collez-la ou choisissez le fichier. Le profil de poste est reconnu d'après l'emploi (champ « Emplois Silae correspondants » des profils).</p>
        <input type="file" accept=".csv,.txt" onChange={async (e) => e.target.files?.[0] && setText(await e.target.files[0].text())} />
        <textarea rows={5} className="mono" value={text} onChange={(e) => setText(e.target.value)} />
        {rows.length > 0 && (
          <table className="tbl compact">
            <thead>
              <tr>
                <th>Personne</th>
                <th>Arrivée</th>
                <th>Emploi</th>
                <th>Profil reconnu</th>
                <th>Site</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={r.exists ? "muted" : ""}>
                  <td>
                    {r.name} {r.exists && <Badge>déjà présente</Badge>}
                  </td>
                  <td>{r.date ? fmtDate(r.date) : <span style={{ color: "#EF3125" }}>date illisible</span>}</td>
                  <td>{r.job || "—"}</td>
                  <td>{r.profile ? r.profile.name : <Badge color="#d97706">à choisir</Badge>}</td>
                  <td>{r.site ? r.site.name : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  );
}
