import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { MaintenanceNotices, MaintenancePage, useMaintenance } from "./ui/Maintenance";
import { useStore } from "./model/store";
import { TYPES } from "./model/schema";
import type { EntityType } from "./model/types";
import { Icon, Modal, Toast, setOpener } from "./ui/kit";
import { EntityPanel, EditForm } from "./ui/EntityPanel";
import { DeviceForm } from "./ui/DeviceForm";
import { SolutionForm, firstIncompleteStep } from "./ui/SolutionForm";
import { ArrivalForm } from "./ui/ArrivalForm";
import { go, useRoute, type Page } from "./ui/nav";
import { DEMO, ROLE_LABEL, api } from "./api";
import Dashboard from "./pages/Dashboard";
import Referential from "./pages/Referential";
import Carto from "./pages/Carto";
import Compliance from "./pages/Compliance";
import Risks from "./pages/Risks";
import Vendors from "./pages/Vendors";
import Discovery from "./pages/Discovery";
import Journal from "./pages/Journal";
import Settings from "./pages/Settings";
import Costs from "./pages/Costs";
import Usage from "./pages/Usage";
import Capacity from "./pages/Capacity";
import Fleet from "./pages/Fleet";
import Arrivals from "./pages/Arrivals";
import DeclarantHome from "./pages/DeclarantHome";
import { has, type ScopeKey, type Scopes } from "./model/scopes";
import type { RoleAccess } from "./model/access";
import { ChangePasswordForm } from "./pages/Login";

const Studio = lazy(() => import("./pages/Studio"));

type Role = ReturnType<ReturnType<typeof useStore.getState>["role"]>;
const DSI: Role[] = ["superadmin", "admin", "editor"];
/** Pilotage : la DSI et les contributeurs métier */
const PILOT: Role[] = [...DSI, "business"];
const ADMIN: Role[] = ["superadmin", "admin"];
const NAV: { id: Page; label: string; icon: string; section?: string; roles?: Role[]; scope?: ScopeKey }[] = [
  { id: "accueil", label: "Tableau de bord", icon: "LayoutDashboard", scope: "solutions" },
  { id: "referentiel", label: "Référentiel SI", icon: "Library", section: "Cartographier", scope: "solutions" },
  { id: "usages", label: "Qui utilise quoi ?", icon: "Grid3x3", scope: "usages" },
  { id: "carto", label: "Cartographie", icon: "Network", scope: "cartographie" },
  { id: "studio", label: "Schémas", icon: "PenTool", scope: "studio" },
  { id: "decouverte", label: "Découverte", icon: "Radar", roles: DSI },
  { id: "couts", label: "Coûts & dépendances", icon: "Coins", section: "Piloter", roles: PILOT, scope: "couts" },
  { id: "conformite", label: "Conformité NIS 2", icon: "ShieldCheck", roles: PILOT, scope: "conformite" },
  { id: "risques", label: "Risques", icon: "ShieldAlert", roles: PILOT, scope: "risques" },
  { id: "fournisseurs", label: "Fournisseurs", icon: "Handshake", roles: PILOT, scope: "fournisseurs" },
  { id: "capacite", label: "Capacité des serveurs", icon: "Server", section: "Infrastructure", roles: DSI, scope: "infra" },
  { id: "parc", label: "Parc & PRA", icon: "Laptop", roles: DSI, scope: "parc" },
  { id: "arrivees", label: "Arrivées", icon: "UserPlus", roles: DSI, scope: "arrivees" },
  { id: "journal", label: "Journal d'audit", icon: "History", section: "Administrer", roles: ADMIN },
  { id: "parametres", label: "Paramètres", icon: "Settings", roles: ADMIN },
];
/** Le déclarant voit son tableau de bord, le référentiel (section « Cartographier ») et
 *  les pages des périmètres que l'administrateur lui a ouverts. Les titres de section
 *  suivent les pages réellement affichées. */
/** Pages masquées pour tous tant qu'un administrateur ne les réaffiche pas (point 54) ; les données restent en base */
export const FLEET_PAGES: Page[] = ["parc", "arrivees"];
export function navFor(role: Role, scopes: Scopes = {}, fleet = false, access: RoleAccess | null = null) {
  // Invité : rien (il ne voit que la page d'attente)
  const visible = NAV.filter((n) => fleet || !FLEET_PAGES.includes(n.id));
  let items = role === "guest" ? [] : role === "declarant" ? visible.filter((n) => n.scope && has(scopes, n.scope)) : visible.filter((n) => !n.roles || n.roles.includes(role));
  // Rôles et accès (28 décembre) : pages choisies par l'administrateur pour tout le rôle ; le tableau de bord reste
  if (access) items = items.filter((n) => n.id === "accueil" || access.pages.includes(n.id));
  const out: typeof NAV = [];
  let section: string | undefined;
  for (const n of NAV) {
    if (n.section) section = n.section;
    if (!items.includes(n)) continue;
    const showSection = section && !out.some((o) => o.section === section);
    out.push({ ...n, section: showSection ? section : undefined });
  }
  return out;
}

export default function App() {
  const route = useRoute();
  // Maintenance (maquettes validées le 18 décembre)
  const maintenance = useMaintenance();
  const db = useStore((s) => s.db);
  const canWrite = useStore((s) => s.canWrite);
  const role = useStore((s) => s.role)();
  const scopes = useStore((s) => s.scopes)();
  const fleet = useStore((s) => s.fleetOn)();
  const access = useStore((s) => s.access)();
  const nav = navFor(role, scopes, fleet, access);
  const [openId, setOpenId] = useState<string>();
  const closePanel = useCallback(() => setOpenId(undefined), []);
  // Compléter une solution étape par étape, à la première étape pas finie
  const [completing, setCompleting] = useState<{ id: string; start: number } | null>(null);
  useEffect(() => {
    (window as any).__complete = (id: string) => {
      const st = useStore.getState();
      const e = st.db.entities[id];
      if (!e) return;
      setOpenId(undefined);
      setCompleting({ id, start: firstIncompleteStep(st.db, e, st.role() === "declarant") });
    };
  }, []);
  const [creating, setCreating] = useState<{ type: EntityType; f?: Record<string, any>; name?: string } | null>(null);
  const [palette, setPalette] = useState(false);

  useEffect(() => { setOpener((id) => setOpenId(id)); }, []);
  // Lien direct vers une fiche (étiquette QR du matériel) : #/parc?fiche=<id>
  const fiche = route.params.fiche;
  useEffect(() => {
    if (fiche && db.entities[fiche]) setOpenId(fiche);
  }, [fiche, !!db.entities[fiche || ""]]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  // ouverture de création depuis n'importe quelle page
  useEffect(() => {
    (window as any).__create = (type: EntityType, f?: Record<string, any>, name?: string) => setCreating({ type, f, name });
  }, []);

  const pending = db.discovery.filter((d) => d.status === "À qualifier").length;
  const toValidate = Object.values(db.entities).filter((e) => e.type === "application" && e.f.validation === "À valider").length;
  const toReview = Object.values(db.entities).filter((e) => e.type === "application" && e.f.review).length;
  const me = useStore((s) => s.username)();
  const myQuestions = Object.values(db.entities).filter((e) => e.type === "application" && e.f.review === "Question" && e.f.reviewBy === me).length;

  let page: React.ReactNode;
  // Une page hors du menu du rôle renvoie vers la première page autorisée
  const pageId: Page = nav.some((n) => n.id === route.page) ? route.page : nav[0].id;
  const isStudio = pageId === "studio";
  switch (pageId) {
    case "referentiel":
      page = <Referential params={route.params} />;
      break;
    case "usages":
      page = <Usage params={route.params} />;
      break;
    case "carto":
      page = <Carto params={route.params} onOpen={setOpenId} />;
      break;
    case "studio":
      page = (
        <Suspense fallback={<div className="loading">Chargement du Studio…</div>}>
          <Studio params={route.params} />
        </Suspense>
      );
      break;
    case "couts":
      page = <Costs />;
      break;
    case "conformite":
      page = <Compliance />;
      break;
    case "risques":
      page = <Risks />;
      break;
    case "fournisseurs":
      page = <Vendors />;
      break;
    case "decouverte":
      page = <Discovery />;
      break;
    case "capacite":
      page = <Capacity />;
      break;
    case "parc":
    case "arrivees":
      page = pageId === "parc" ? <Fleet /> : <Arrivals />;
      break;
    case "journal":
      page = <Journal />;
      break;
    case "parametres":
      page = <Settings params={route.params} />;
      break;
    default:
      page = role === "declarant" ? <DeclarantHome /> : <Dashboard />;
  }

  const isAdminRole = role === "admin" || role === "superadmin";
  if (maintenance.state === "active" && !isAdminRole) return <MaintenancePage m={maintenance} onBack={DEMO ? () => undefined : undefined} />;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand" onClick={() => go(nav[0].id)}>
          <img src={DEMO ? "./logo.png" : "/logo.png"} alt="Dyneff" className="brand-logo" />
          <div>
            <div className="brand-n">
              Dyn<b>MapSI</b>
            </div>
            <div className="brand-s">Cartographie du SI</div>
          </div>
        </div>
        <nav>
          {nav.map((n) => (
            <React.Fragment key={n.id}>
              {n.section && <div className="nav-sec">{n.section}</div>}
              <button className={`nav-i ${pageId === n.id ? "on" : ""}`} onClick={() => go(n.id)}>
                <Icon name={n.icon} size={17} />
                <span>{n.label}</span>
                {n.id === "decouverte" && pending > 0 && <span className="nav-badge">{pending}</span>}
                {n.id === "parametres" && (db.pendingAccess || []).length > 0 && <span className="nav-badge" title="Personnes connectées en attente d'un accès">{db.pendingAccess!.length}</span>}
                {n.id === "accueil" && toValidate + toReview > 0 && canWrite("validate") && <span className="nav-badge" title="Déclarations à valider et modifications à relire">{toValidate + toReview}</span>}
                {n.id === "referentiel" && role === "declarant" && myQuestions > 0 && <span className="nav-badge" title="Questions de la DSI">{myQuestions}</span>}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <div className="side-foot">
          <div className="muted small">{DEMO ? "Démonstration : données gardées dans ce navigateur" : "Dyneff · DSI"}</div>
        </div>
      </aside>

      <div className="main">
        <InstanceBanner />
        <MaintenanceNotices m={maintenance} admin={isAdminRole} />
        <header className="topbar">
          <button className="search" onClick={() => setPalette(true)}>
            <Icon name="Search" />
            <span>Rechercher une solution, un serveur, un service…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <span className="grow" />
          {canWrite() && <NewMenu onPick={(t) => setCreating({ type: t })} />}
          <UserMenu />
        </header>
        <div className={`content ${isStudio ? "full" : ""}`}>{page}</div>
      </div>

      {openId && <EntityPanel key={openId} id={openId} onClose={closePanel} />}
      {creating && creating.type === "device" && <DeviceForm initial={creating.f} onClose={() => setCreating(null)} onOpen={(id) => (setCreating(null), setOpenId(id))} />}
      {creating && creating.type === "arrival" && <ArrivalForm initial={creating.f} onClose={() => setCreating(null)} onCreated={(id) => go("arrivees", { id })} />}
      {creating && creating.type === "application" && <SolutionForm initial={creating.f} initialName={creating.name} onClose={() => setCreating(null)} />}
      {completing && <SolutionForm key={completing.id} id={completing.id} start={completing.start} onClose={() => setCompleting(null)} />}
      {creating && !["device", "arrival", "application"].includes(creating.type) && (
        <Modal title={creating.type === "application" && useStore.getState().role() === "declarant" ? "Déclarer une solution" : `Nouveau : ${TYPES[creating.type].label.toLowerCase()}`} onClose={() => setCreating(null)} wide>
          <EditForm e={{ type: creating.type, name: creating.name || "", f: creating.f || {} }} onDone={() => setCreating(null)} onCreated={(id) => setOpenId(id)} />
        </Modal>
      )}
      {palette && <Palette onClose={() => setPalette(false)} onOpen={(id) => (setOpenId(id), setPalette(false))} />}
      <Toast />
    </div>
  );
}

const FLEET_TYPES: EntityType[] = ["device", "profile", "arrival"];
function NewMenu({ onPick }: { onPick: (t: EntityType) => void }) {
  const [open, setOpen] = useState(false);
  const canWrite = useStore((s) => s.canWrite);
  const fleet = useStore((s) => s.fleetOn)();
  return (
    <div className="dropdown">
      <button className="btn btn-primary" onClick={() => setOpen(!open)}>
        <Icon name="Plus" /> Nouveau
      </button>
      {open && (
        <div className="menu" onMouseLeave={() => setOpen(false)}>
          {(["application", "infra", "data", "actor", "site", "vendor", "risk", "device", "profile", "arrival"] as EntityType[]).filter((t) => canWrite(t) && (fleet || !FLEET_TYPES.includes(t))).map((t) => (
            <button key={t} onClick={() => (onPick(t), setOpen(false))}>
              <Icon name={TYPES[t].icon} size={15} style={{ color: TYPES[t].color }} />
              {TYPES[t].label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Palette({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const results = useMemo(() => {
    const n = q.toLowerCase().trim();
    const ents = Object.values(db.entities)
      .filter((e) => !n || e.name.toLowerCase().includes(n) || (e.code || "").toLowerCase().includes(n) || (e.f.hostname || "").toLowerCase().includes(n) || (e.f.ip || "").includes(n))
      .slice(0, 12)
      .map((e) => ({ id: e.id, label: e.name, sub: TYPES[e.type].label, icon: TYPES[e.type].icon, color: TYPES[e.type].color, run: () => onOpen(e.id) }));
    const pages = navFor(useStore.getState().role(), useStore.getState().scopes(), useStore.getState().fleetOn(), useStore.getState().access()).filter((p) => !n || p.label.toLowerCase().includes(n)).map((p) => ({ id: p.id, label: p.label, sub: "Aller à", icon: p.icon, color: "#64748b", run: () => (go(p.id), onClose()) }));
    return [...ents, ...pages].slice(0, 16);
  }, [q, db.entities]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette">
        <div className="palette-in">
          <Icon name="Search" />
          <input
            autoFocus
            value={q}
            placeholder="Nom, code, nom d'hôte, IP…"
            onChange={(e) => (setQ(e.target.value), setI(0))}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") setI((x) => Math.min(x + 1, results.length - 1));
              if (e.key === "ArrowUp") setI((x) => Math.max(x - 1, 0));
              if (e.key === "Enter") results[i]?.run();
            }}
          />
        </div>
        <div className="palette-r">
          {results.map((r, k) => (
            <button key={r.id + k} className={k === i ? "on" : ""} onMouseEnter={() => setI(k)} onClick={r.run}>
              <Icon name={r.icon} size={16} style={{ color: r.color }} />
              <span className="grow">{r.label}</span>
              <span className="muted small">{r.sub}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Bandeau qui distingue la version de test et la recette de la production. */
function InstanceBanner() {
  const [label, setLabel] = useState<string | null>(DEMO ? "Version de test : données de démonstration, gardées dans ce navigateur" : null);
  useEffect(() => {
    if (DEMO) return;
    api
      .get("/auth/providers")
      .then((p: any) => setLabel(p?.instance || null))
      .catch(() => {});
  }, []);
  if (!label) return null;
  return (
    <div className="instance-banner" role="status">
      <Icon name="FlaskConical" size={15} /> {label}
    </div>
  );
}

const DEMO_USERS: [string, keyof typeof ROLE_LABEL][] = [
  ["Rémi (Méthodes & Process)", "admin"],
  ["Raphaël (DSI)", "editor"],
  ["Lionel (déclarant infra)", "declarant"],
  ["Équipe dev (déclarant)", "declarant"],
  ["Contributeur Qualité", "business"],
  ["Référent GazElec (déclarant)", "declarant"],

];

function UserMenu() {
  const db = useStore((s) => s.db);
  const setUser = useStore((s) => s.setUser);
  const me = useStore((s) => s.me);
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const notify = useStore((s) => s.notify);
  const logout = async () => {
    await api.post("/auth/logout").catch(() => {});
    location.href = "/login";
  };
  return (
    <div className="dropdown">
      <button className="user" onClick={() => setOpen(!open)} title={DEMO ? "Utilisateur de démonstration" : me?.username}>
        <div className="avatar">{(me?.display_name || db.currentUser || "?").slice(0, 1)}</div>
        <span className="user-n">
          {me?.display_name || db.currentUser}
          {/* Le rôle n'est affiché qu'aux administrateurs : seul l'administrateur sait à quoi chacun a accès (17 décembre) */}
          {me && (me.role === "admin" || me.role === "superadmin") && <small>{ROLE_LABEL[me.role]} · {{ entra: "Microsoft", ad: "Active Directory", dev: "Démo", local: "Compte DynMapSI" }[me.auth_source]}</small>}
          {DEMO && <small>{["admin", "superadmin"].includes(db.demoRole || "admin") ? `${ROLE_LABEL[db.demoRole || "admin"]} · ` : ""}démo</small>}
        </span>
      </button>
      {open && DEMO && (
        <div className="menu" onMouseLeave={() => setOpen(false)}>
          <div className="menu-t">Tester un autre profil</div>
          {DEMO_USERS.map(([u, r]) => (
            <button key={u} onClick={() => (setUser(u), setOpen(false))} className={db.currentUser === u ? "on" : ""}>
              <Icon name="Users" size={15} /> {u.replace(/ \(.*\)$/, "")} — {ROLE_LABEL[r]}
            </button>
          ))}
        </div>
      )}
      {open && !DEMO && (
        <div className="menu" onMouseLeave={() => setOpen(false)}>
          {me?.auth_source === "local" && (
            <button onClick={() => (setPwOpen(true), setOpen(false))}>
              <Icon name="KeyRound" size={15} /> Changer mon mot de passe
            </button>
          )}
          <button onClick={logout}>
            <Icon name="LogOut" size={15} /> Se déconnecter
          </button>
        </div>
      )}
      {pwOpen && (
        <Modal title="Changer mon mot de passe" onClose={() => setPwOpen(false)}>
          <ChangePasswordForm email={me?.username} onDone={() => (setPwOpen(false), notify("Mot de passe changé. Vos autres sessions ont été fermées."))} onCancel={() => setPwOpen(false)} />
        </Modal>
      )}
    </div>
  );
}
