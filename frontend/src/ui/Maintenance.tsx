import { useEffect, useState } from "react";
import { DEMO } from "../api";
import { useStore } from "../model/store";
import { hour, readMaintenance, when } from "../model/maintenance";
import type { Maintenance } from "../model/maintenance";
import { Icon } from "./kit";
import { go } from "./nav";

// =====================================================================
// Maintenance côté utilisateurs (maquettes A et C validées le 18 décembre)
// - la page « DynMapSI est en maintenance », qui rouvre seule ;
// - le bandeau d'annonce, le rappel 10 minutes avant, le message de retour.
// =====================================================================

const BACK = "dynmapsi.maintenance.retour";
const SEEN = "dynmapsi.maintenance.vu";
const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k) || "";
    } catch {
      return "";
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sans stockage : le bandeau revient au rechargement */
    }
  },
};

export function MaintenanceIllustration() {
  return (
    <svg width="220" height="150" viewBox="0 0 220 150" fill="none" aria-hidden="true">
      <rect x="10" y="18" width="200" height="118" rx="14" fill="#F8FAFC" stroke="#E4E7EC" />
      <g stroke="#D0D5DD" strokeWidth="2">
        <path d="M60 58L110 46M60 58L84 104M110 46L160 66M84 104L136 108M160 66L136 108" />
      </g>
      <rect x="40" y="44" width="40" height="28" rx="6" fill="#fff" stroke="#4A72B8" strokeWidth="2" />
      <rect x="92" y="32" width="40" height="28" rx="6" fill="#fff" stroke="#3B8C5A" strokeWidth="2" />
      <rect x="142" y="52" width="40" height="28" rx="6" fill="#fff" stroke="#7F56D9" strokeWidth="2" />
      <rect x="64" y="92" width="40" height="28" rx="6" fill="#fff" stroke="#667085" strokeWidth="2" />
      <rect x="116" y="96" width="40" height="28" rx="6" fill="#FDECEA" stroke="#EF3125" strokeWidth="2" />
      <g transform="translate(160 96)">
        <circle r="22" fill="#EF3125" />
        <path d="M-8 8l9-9m3-7a6 6 0 0 0-7.5 7.5L-9 4.5a2.1 2.1 0 0 0 3 3l4.5-4.5a6 6 0 0 0 7.5-7.5l-3.5 3.5-3-.5-.5-3z" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </g>
    </svg>
  );
}

/** La page vue par tous pendant la maintenance (sauf les administrateurs) */
export function MaintenancePage({ m, onBack }: { m?: Maintenance | null; onBack?: () => void }) {
  const [cur, setCur] = useState<Maintenance | null | undefined>(m);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const v = await readMaintenance();
        if (stop) return;
        if (v.state !== "active") {
          sessionStorage.setItem(BACK, "1");
          if (onBack) onBack();
          else location.reload();
          return;
        }
        setCur(v);
      } catch {
        /* serveur arrêté pendant la mise à jour : on réessaie */
      }
    };
    const t = setInterval(tick, DEMO ? 3000 : 20000);
    tick();
    return () => ((stop = true), clearInterval(t));
  }, []);
  const end = cur?.end ? Date.parse(cur.end) : NaN;
  const back = Number.isFinite(end) ? (end > Date.now() ? <>Retour prévu <b>vers {hour(cur!.end)}</b>.</> : <>Retour dans quelques instants.</>) : <>Retour dans quelques minutes.</>;
  return (
    <div className="mt-page" role="main">
      <div className="mt-logo">
        <span className="mt-mark">
          <Icon name="Network" size={18} />
        </span>
        <div>
          <b>DynMapSI</b>
          <small>Cartographie du SI · Dyneff</small>
        </div>
      </div>
      <div className="mt-box">
        <MaintenanceIllustration />
        <span className="mt-badge">
          <i /> Maintenance en cours
        </span>
        <h1>DynMapSI est en maintenance</h1>
        <p>
          {back}
          <br />
          Vos données sont conservées.
        </p>
        <div className="mt-auto">
          <span className="mt-spin" /> La page se recharge toute seule.
        </div>
        {DEMO && (
          <button className="mt-demo" onClick={() => useStore.getState().setUser("Rémi (Méthodes & Process)")}>
            Version de test : revenir en administrateur pour rouvrir
          </button>
        )}
      </div>
    </div>
  );
}

/** État de la maintenance, relu régulièrement (plus souvent à l'approche de la fermeture) */
export function useMaintenance(): Maintenance {
  const [m, setM] = useState<Maintenance>({ state: "open" });
  const [, tick] = useState(0);
  useEffect(() => {
    let stop = false;
    let timer: any;
    const run = async () => {
      let next = 60000;
      try {
        const v = await readMaintenance();
        if (stop) return;
        setM(v);
        if (v.state === "scheduled" && v.start && Date.parse(v.start) - Date.now() < 15 * 60000) next = 10000;
        if (DEMO) next = Math.min(next, 3000);
      } catch {
        /* réessai plus tard */
      }
      if (!stop) timer = setTimeout(run, next);
    };
    run();
    const now = () => (clearTimeout(timer), run());
    window.addEventListener("dynsi:maintenance-changed", now);
    const clock = setInterval(() => tick((n) => n + 1), 15000);
    return () => ((stop = true), clearTimeout(timer), clearInterval(clock), window.removeEventListener("dynsi:maintenance-changed", now));
  }, []);
  // Une maintenance programmée commence à son heure, même entre deux lectures
  if (m.state === "scheduled" && m.start && Date.parse(m.start) <= Date.now()) return { ...m, state: "active" };
  return m;
}

/** Bandeau d'annonce, rappel 10 minutes avant, bandeau « fermé aux utilisateurs » pour les administrateurs */
export function MaintenanceNotices({ m, admin }: { m: Maintenance; admin: boolean }) {
  const notify = useStore((s) => s.notify);
  const [, redraw] = useState(0);
  const key = `${m.start}|${m.end}`;
  useEffect(() => {
    if (sessionStorage.getItem(BACK)) {
      sessionStorage.removeItem(BACK);
      notify("DynMapSI est de retour : la mise à jour est terminée et vos fiches sont toutes là.");
    }
  }, []);
  if (m.state === "active" && admin)
    return (
      <div className="mt-bar active" role="status">
        <i />
        <b>Maintenance en cours :</b> DynMapSI est fermé aux utilisateurs{m.end ? `, retour prévu vers ${hour(m.end)}` : ""}.
        <span className="grow" />
        <button onClick={() => go("parametres", { section: "maintenance" })}>Gérer la maintenance</button>
      </div>
    );
  if (m.state !== "scheduled" || !m.start) return null;
  const left = Date.parse(m.start) - Date.now();
  const soon = left > 0 && left <= 10 * 60000;
  const hidden = store.get(SEEN) === key;
  const remindKey = `${SEEN}.rappel`;
  return (
    <>
      {!hidden && (
        <div className="mt-bar" role="status">
          <i />
          <b>Maintenance {when(m)}.</b> DynMapSI sera fermé : enregistrez vos saisies avant {hour(m.start)}. Rien de ce qui est enregistré ne sera perdu.
          <span className="grow" />
          <button onClick={() => (store.set(SEEN, key), redraw((n) => n + 1))}>Compris</button>
        </div>
      )}
      {soon && store.get(remindKey) !== key && (
        <div className="mt-remind" role="alert">
          <b>DynMapSI ferme dans {Math.max(1, Math.round(left / 60000))} minute{left > 90000 ? "s" : ""}</b>
          <span>Enregistrez la fiche en cours maintenant : un brouillon non enregistré serait perdu.</span>
          <div>
            <button onClick={() => (store.set(remindKey, key), redraw((n) => n + 1))}>Compris</button>
          </div>
        </div>
      )}
    </>
  );
}
