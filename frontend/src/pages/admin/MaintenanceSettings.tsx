import { useEffect, useState } from "react";
import { useStore } from "../../model/store";
import { changeMaintenance, day, hour, readMaintenance, sameDay } from "../../model/maintenance";
import type { Maintenance } from "../../model/maintenance";
import { Btn } from "../../ui/kit";

// =====================================================================
// Paramètres › Maintenance (maquette validée le 18 décembre)
// Ouvert : programmer ou fermer maintenant. Programmée : modifier ou
// annuler. En cours : repousser le retour ou rouvrir DynMapSI.
// =====================================================================

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** Jour et heure saisis (heure locale) → ISO */
const at = (dayStr: string, time: string) => (dayStr && /^\d{2}:\d{2}$/.test(time) ? new Date(`${dayStr}T${time}:00`).toISOString() : "");

const HOURS = ["12:00", "17:30", "18:00", "19:00", "20:00"];
const DURS = [15, 30, 60, 120, 180];
const NIGHT = -1; // « Toute la nuit » : retour le lendemain à 7 h 00
const addDays = (x: Date, n: number) => {
  const y = new Date(x);
  y.setDate(y.getDate() + n);
  return y;
};
const durLabel = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${pad(min % 60)}` : ""}`);
const hourLabel = (t: string) => t.replace(":", " h ").replace(/^0/, "");
/** Dans 15 minutes, arrondi aux 5 minutes */
const soon = () => {
  const x = new Date(Date.now() + 15 * 60000);
  x.setSeconds(0, 0);
  x.setMinutes(Math.ceil(x.getMinutes() / 5) * 5);
  return x;
};
/** Heure de retour : début + durée, ou le lendemain à 7 h 00 */
const endFrom = (startIso: string, dur: number) => {
  if (!startIso) return "";
  const s = new Date(startIso);
  if (dur !== NIGHT) return new Date(s.getTime() + dur * 60000).toISOString();
  const e = addDays(s, 1);
  e.setHours(7, 0, 0, 0);
  return e.toISOString();
};
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

export function MaintenanceSettings() {
  const notify = useStore((s) => s.notify);
  const [m, setM] = useState<Maintenance | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const today = new Date();
  const todayStr = ymd(today);
  const days = Array.from({ length: 6 }, (_, i) => addDays(today, i));
  const firstHour = () => HOURS.find((h) => Date.parse(at(todayStr, h)) > Date.now() + 60000);
  const [d, setD] = useState(todayStr);
  const [dayOther, setDayOther] = useState(false);
  const [t1, setT1] = useState(() => firstHour() || hhmm(soon()));
  const [hourMode, setHourMode] = useState<"list" | "soon" | "other">(() => (firstHour() ? "list" : "soon"));
  const [dur, setDur] = useState(60);
  const [ret, setRet] = useState("");
  const load = async () => {
    try {
      const v = await readMaintenance();
      setM(v);
      if (v.end) setRet(hhmm(new Date(v.end)));
    } catch {
      setM({ state: "open" });
    }
  };
  useEffect(() => {
    load();
    const t = setInterval(() => {
      load();
      tick((n) => n + 1); // griser les heures qui passent
    }, 15000);
    return () => clearInterval(t);
  }, []);
  const act = async (a: Parameters<typeof changeMaintenance>[0], ok: string) => {
    setBusy(true);
    try {
      const v = await changeMaintenance(a);
      setM(v);
      if (v.end) setRet(hhmm(new Date(v.end)));
      setEditing(false);
      notify(ok);
    } catch (e: any) {
      notify(e.message || "Action impossible", "warn");
    } finally {
      setBusy(false);
    }
  };
  const isToday = d === todayStr;
  const passed = (t: string) => isToday && Date.parse(at(d, t)) <= Date.now() + 60000;
  const pickDay = (v: string, other = false) => {
    setD(v);
    setDayOther(other);
    if (v !== todayStr && hourMode === "soon") {
      setHourMode("list");
      setT1("17:30");
    }
  };
  const startIso = hourMode === "soon" && isToday ? (Date.parse(at(d, t1)) > Date.now() ? at(d, t1) : soon().toISOString()) : at(d, t1);
  const endIso = endFrom(startIso, dur);
  const startOk = !!startIso && Date.parse(startIso) > Date.now();
  const summary = startIso ? `${cap(day(startIso))}, de ${hour(startIso)} à ${hour(endIso)}${sameDay(startIso, endIso) ? "" : " le lendemain"}` : "";
  const schedule = () => act({ action: "schedule", start: startIso, end: endIso }, `Maintenance programmée : ${summary}`);
  const closeNow = () => {
    const e = endFrom(new Date().toISOString(), dur);
    if (!window.confirm(`Fermer DynMapSI aux utilisateurs maintenant ?\n\nIls verront la page de maintenance, avec un retour prévu vers ${hour(e)}. Une saisie en cours non enregistrée sera perdue. Les administrateurs gardent l'accès.`)) return;
    act({ action: "now", end: e }, "DynMapSI est fermé aux utilisateurs");
  };
  const setReturn = () => {
    if (!m?.start || !/^\d{2}:\d{2}$/.test(ret)) return;
    let e = new Date(`${ymd(new Date())}T${ret}:00`);
    if (e.getTime() <= Date.now()) e = new Date(e.getTime() + 86400000);
    act({ action: "extend", end: e.toISOString() }, `Retour prévu vers ${hour(e.toISOString())}`);
  };
  const startEdit = () => {
    const s = new Date(m!.start!);
    const e = new Date(m!.end!);
    const v = ymd(s);
    setD(v);
    setDayOther(!days.some((x) => ymd(x) === v));
    const t = hhmm(s);
    setT1(t);
    setHourMode(HOURS.includes(t) ? "list" : "other");
    const night = e.getHours() === 7 && e.getMinutes() === 0 && ymd(e) === ymd(addDays(s, 1));
    setDur(night ? NIGHT : Math.max(5, Math.round((e.getTime() - s.getTime()) / 60000)));
    setEditing(true);
  };
  if (!m) return <div className="muted">Chargement…</div>;
  const durs = DURS.includes(dur) || dur === NIGHT ? DURS : [...DURS, dur].sort((x, y) => x - y);
  const form = (
    <div className="card mt-form">
      <h3>{m.state === "scheduled" ? "Modifier la maintenance" : "Programmer une maintenance"}</h3>
      <div className="mt-q">Quel jour ?</div>
      <div className="mt-chips">
        {days.map((x, i) => {
          const v = ymd(x);
          const wd = x.toLocaleDateString("fr-FR", { weekday: "short" });
          return (
            <button key={v} type="button" className={`mt-chip day${!dayOther && d === v ? " on" : ""}`} onClick={() => pickDay(v)}>
              <small>{i === 0 ? "Aujourd'hui" : i === 1 ? "Demain" : wd}</small>
              <b>{i < 2 ? `${wd} ${x.getDate()}` : x.getDate()}</b>
            </button>
          );
        })}
        {dayOther ? (
          <input className="ip-in mt-chip-in" type="date" aria-label="Autre jour" value={d} min={todayStr} onChange={(e) => e.target.value && pickDay(e.target.value, true)} autoFocus />
        ) : (
          <button type="button" className="mt-chip other day" onClick={() => setDayOther(true)}>
            📅 Autre jour
          </button>
        )}
      </div>
      <div className="mt-q">À quelle heure fermer ?</div>
      <div className="mt-chips">
        {isToday && (
          <button
            type="button"
            className={`mt-chip${hourMode === "soon" ? " on" : ""}`}
            onClick={() => {
              setHourMode("soon");
              setT1(hhmm(soon()));
            }}
          >
            Dans 15 min
          </button>
        )}
        {HOURS.map((h) => (
          <button
            key={h}
            type="button"
            className={`mt-chip${hourMode === "list" && t1 === h ? " on" : ""}`}
            disabled={passed(h)}
            onClick={() => {
              setHourMode("list");
              setT1(h);
            }}
          >
            {hourLabel(h)}
          </button>
        ))}
        {hourMode === "other" ? (
          <input className="ip-in mt-chip-in" type="time" aria-label="Autre heure" value={t1} onChange={(e) => e.target.value && setT1(e.target.value)} autoFocus />
        ) : (
          <button type="button" className="mt-chip other" onClick={() => setHourMode("other")}>
            Autre heure
          </button>
        )}
      </div>
      <div className="mt-q">Pour combien de temps ?</div>
      <div className="mt-chips">
        {durs.map((n) => (
          <button key={n} type="button" className={`mt-chip${dur === n ? " on" : ""}`} onClick={() => setDur(n)}>
            {durLabel(n)}
          </button>
        ))}
        <button type="button" className={`mt-chip${dur === NIGHT ? " on" : ""}`} onClick={() => setDur(NIGHT)}>
          Toute la nuit
        </button>
      </div>
      <div className={`mt-sum${startOk ? "" : " warn"}`}>
        {startOk ? (
          <>
            {cap(day(startIso))}, <b>de {hour(startIso)} à {hour(endIso)}{sameDay(startIso, endIso) ? "" : " le lendemain"}</b>
          </>
        ) : (
          "Cette heure est déjà passée : choisis-en une autre."
        )}
      </div>
      <div className="row gap-s" style={{ marginTop: 18 }}>
        <Btn kind="primary" disabled={busy || !startOk} onClick={schedule}>
          Programmer
        </Btn>
        {m.state === "open" ? (
          <Btn disabled={busy} onClick={closeNow}>
            Fermer maintenant
          </Btn>
        ) : (
          <Btn onClick={() => setEditing(false)}>Annuler la modification</Btn>
        )}
      </div>
    </div>
  );
  return (
    <div className="stack mt-admin">
      <h2>Maintenance</h2>
      {m.state === "open" && (
        <>
          <Status kind="open" title="DynMapSI est ouvert" sub="Aucune maintenance prévue" />
          {form}
          <Preview label="Ce que voient les utilisateurs pendant une maintenance" end={endIso} />
        </>
      )}
      {m.state === "scheduled" && (
        <>
          <Status kind="scheduled" title="Maintenance programmée" sub={`Le ${day(m.start)}, de ${hour(m.start)} à ${hour(m.end)} · le bandeau est affiché à tous`} />
          {editing ? (
            form
          ) : (
            <div className="row gap-s">
              <Btn onClick={startEdit}>
                Modifier
              </Btn>
              <button className="btn mt-danger" disabled={busy} onClick={() => window.confirm("Annuler la maintenance programmée ? Le bandeau disparaît pour tout le monde.") && act({ action: "cancel" }, "Maintenance annulée")}>
                Annuler la maintenance
              </button>
            </div>
          )}
          <Preview label={`Ce que verront les utilisateurs à ${hour(m.start)}`} end={m.end || ""} />
        </>
      )}
      {m.state === "active" && (
        <>
          <Status kind="active" title="DynMapSI est fermé aux utilisateurs" sub={`Depuis ${hour(m.start)}${m.end ? ` · retour prévu vers ${hour(m.end)}` : ""}`} />
          <div className="card mt-form">
            <h3>Retour prévu</h3>
            <div className="row gap-s" style={{ alignItems: "center", flexWrap: "wrap" }}>
              <input className="ip-in" type="time" aria-label="Retour prévu" value={ret} onChange={(e) => setRet(e.target.value)} onBlur={() => m.end && ret !== hhmm(new Date(m.end)) && setReturn()} style={{ width: 120 }} />
              {[15, 30, 60].map((n) => (
                <Btn key={n} disabled={busy} onClick={() => act({ action: "extend", minutes: n }, `Retour repoussé de ${n === 60 ? "1 h" : `${n} min`}`)}>
                  + {n === 60 ? "1 h" : `${n} min`}
                </Btn>
              ))}
            </div>
            <div style={{ marginTop: 18 }}>
              <Btn kind="primary" disabled={busy} onClick={() => window.confirm("Rouvrir DynMapSI à tout le monde ?") && act({ action: "reopen" }, "DynMapSI est rouvert")}>
                Rouvrir DynMapSI
              </Btn>
            </div>
          </div>
          <p className="muted">Les administrateurs gardent l'accès pour vérifier avant de rouvrir.</p>
        </>
      )}
    </div>
  );
}

function Status({ kind, title, sub }: { kind: "open" | "scheduled" | "active"; title: string; sub: string }) {
  return (
    <div className={`mt-status ${kind}`} role="status">
      <i />
      <div>
        <b>{title}</b>
        <span>{sub}</span>
      </div>
    </div>
  );
}

function Preview({ label, end }: { label: string; end: string }) {
  return (
    <div>
      <div className="muted small" style={{ marginBottom: 8 }}>
        {label}
      </div>
      <div className="mt-preview" aria-hidden="true">
        <span className="mt-badge sm">
          <i /> Maintenance en cours
        </span>
        <b>DynMapSI est en maintenance</b>
        <span>
          Retour prévu <b>vers {hour(end) || "…"}</b>.
          <br />
          Vos données sont conservées.
        </span>
      </div>
    </div>
  );
}
