import React, { useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../ui/kit";

// =====================================================================
// Écran de connexion — même présentation que DynProjet :
// Microsoft (SSO) en premier, puis e-mail / identifiant Windows + mot de passe.
// Le même formulaire sert aux comptes locaux DynMapSI et à l'Active Directory.
// =====================================================================

interface Providers {
  entra: boolean;
  ad: boolean;
  local: boolean;
  dev: boolean;
  adDomain: string | null;
}

const MsLogo = () => (
  <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden>
    <rect x="1" y="1" width="9" height="9" fill="#f25022" />
    <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
    <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
    <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
  </svg>
);

/** Fond décoratif : cartes de solutions estompées, comme les tickets de DynProjet */
const DECOR = ["SAGE", "ESKER", "GESCOM", "ANAEL", "BOB", "M365", "N8N", "ENTRA", "AD", "DYNPROJECT", "DARKTRACE", "DYNIA"];
function Decor() {
  return (
    <div className="lg-decor" aria-hidden>
      {Array.from({ length: 3 }).map((_, col) => (
        <div key={col} className="lg-col">
          {Array.from({ length: 7 }).map((_, i) => {
            const name = DECOR[(col * 7 + i * 5) % DECOR.length];
            return (
              <div key={i} className="lg-tile">
                <span>{name}</span>
                <i style={{ width: `${55 + ((col * 13 + i * 17) % 35)}%` }} />
                <i style={{ width: `${30 + ((col * 7 + i * 11) % 40)}%` }} />
                {(col + i) % 3 === 0 && <b />}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="lg">
      <Decor />
      <div className="lg-main">
        <div className="lg-brand">
          <img src="/logo.png" alt="Dyneff" />
          <span className="lg-sep" />
          <span className="lg-app">DynMapSI</span>
        </div>
        <h1 className="lg-title">Votre SI, au clair.</h1>
        <p className="lg-sub">Solutions, coûts, dépendances et impacts, au même endroit.</p>
        {children}
      </div>
      <div className="lg-band" aria-hidden />
    </div>
  );
}

function PasswordInput({ value, onChange, autoComplete, id, autoFocus }: { value: string; onChange: (v: string) => void; autoComplete: string; id: string; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="lg-pwd">
      <input id={id} type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} required autoFocus={autoFocus} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"} title={show ? "Masquer" : "Afficher"}>
        <Icon name={show ? "EyeOff" : "Eye"} size={16} />
      </button>
    </div>
  );
}

export default function Login({ onLogged }: { onLogged: (typedPassword?: string) => void }) {
  const [p, setP] = useState<Providers | null>(null);
  const [login, setLogin] = useState("");
  const [pwd, setPwd] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(() => new URLSearchParams(location.search).get("error") || "");

  useEffect(() => {
    api.get("/auth/providers").then(setP).catch(() => setErr("Service indisponible. Réessayez dans un instant."));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const me = await api.post("/auth/login", { login: login.trim(), password: pwd });
      history.replaceState(null, "", "/");
      onLogged(me?.must_change ? pwd : undefined);
    } catch (x: any) {
      setErr(x.message);
      setPwd("");
    } finally {
      setBusy(false);
    }
  };
  const dev = async (role: string, preset?: string) => {
    await api.post("/auth/dev/login", { role, preset });
    history.replaceState(null, "", "/");
    onLogged();
  };

  const form = p?.local || p?.ad;
  const label = p?.ad && p?.local ? "E-mail ou identifiant Windows" : p?.ad ? "Identifiant Windows" : "E-mail";
  const placeholder = p?.ad && !p?.local ? (p.adDomain ? `${p.adDomain}\\identifiant` : "identifiant") : "prenom.nom@dyneff.fr";

  return (
    <Shell>
      <div className="lg-card">
        <h2>Connexion</h2>
        <p className="lg-muted">Accédez à votre espace DynMapSI.</p>
        {err && (
          <div className="lg-err" role="alert">
            <Icon name="CircleAlert" size={16} /> {err}
          </div>
        )}
        {p?.entra && (
          <>
            <a className="lg-ms" href="/auth/entra/login">
              <MsLogo /> Se connecter avec Microsoft
            </a>
            <p className="lg-hint">Les mêmes identifiants que votre PC, Outlook et Teams</p>
          </>
        )}
        {p?.entra && form && <div className="lg-or">ou</div>}
        {form && (
          <form onSubmit={submit} className="lg-form">
            <label htmlFor="lg-login">{label}</label>
            <input id="lg-login" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} placeholder={placeholder} required autoFocus={!p?.entra} />
            <label htmlFor="lg-pwd">Mot de passe</label>
            <PasswordInput id="lg-pwd" autoComplete="current-password" value={pwd} onChange={setPwd} />
            <button className="lg-submit" disabled={busy}>
              <Icon name={busy ? "LoaderCircle" : "Lock"} size={16} /> {busy ? "Vérification…" : "Se connecter"}
            </button>
          </form>
        )}
        {p?.dev && (
          <div className="lg-dev">
            <div className="lg-muted">Connexion de démonstration (désactivée en production)</div>
            <div className="row wrap gap-s">
              {[
                ["superadmin", "Super admin"],
                ["admin", "Administrateur"],
                ["editor", "Contributeur"],
                ["business", "Contributeur métier"],
                ["declarant", "Déclarant"],
                ["guest", "Invité (sans accès)"],
                ["declarant:infra", "Déclarant infra"],
                ["declarant:dev", "Déclarant dev"],
              ].map(([r, l]) => (
                <button key={r} className="btn btn-sm" onClick={() => dev(r.split(":")[0], r.split(":")[1])}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        )}
        {p && !p.entra && !form && !p.dev && <div className="lg-err">Aucune méthode de connexion n'est configurée (voir .env).</div>}
      </div>
      <p className="lg-foot">Accès réservé aux collaborateurs Dyneff. Chaque connexion est journalisée.</p>
    </Shell>
  );
}

/** Règles affichées en direct (les mêmes que celles contrôlées par le serveur) */
export function passwordChecks(pw: string, email?: string) {
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(pw)).length;
  const local = String(email || "").split("@")[0].toLowerCase();
  return [
    { ok: pw.length >= 12, text: "12 caractères au moins" },
    { ok: kinds >= 3, text: "3 types parmi : minuscules, majuscules, chiffres, symboles" },
    { ok: !(local.length >= 4 && pw.toLowerCase().includes(local)), text: "ne contient pas votre identifiant" },
  ];
}

export function ChangePasswordForm({ current: initial = "", email, onDone, onCancel, cancelLabel = "Annuler" }: { current?: string; email?: string; onDone: () => void; onCancel?: () => void; cancelLabel?: string }) {
  const [current, setCurrent] = useState(initial);
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const checks = passwordChecks(next, email);
  const valid = checks.every((c) => c.ok) && next === again && !!current;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setErr("");
    try {
      await api.post("/auth/password", { current, next });
      onDone();
    } catch (x: any) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="lg-form">
      {err && (
        <div className="lg-err" role="alert">
          <Icon name="CircleAlert" size={16} /> {err}
        </div>
      )}
      {!initial && (
        <>
          <label htmlFor="pw-cur">Mot de passe actuel</label>
          <PasswordInput id="pw-cur" autoComplete="current-password" value={current} onChange={setCurrent} autoFocus />
        </>
      )}
      <label htmlFor="pw-new">Nouveau mot de passe</label>
      <PasswordInput id="pw-new" autoComplete="new-password" value={next} onChange={setNext} autoFocus={!!initial} />
      <ul className="lg-rules">
        {checks.map((c) => (
          <li key={c.text} className={c.ok ? "ok" : ""}>
            <Icon name={c.ok ? "CircleCheck" : "Circle"} size={14} /> {c.text}
          </li>
        ))}
      </ul>
      <label htmlFor="pw-again">Confirmez le nouveau mot de passe</label>
      <PasswordInput id="pw-again" autoComplete="new-password" value={again} onChange={setAgain} />
      {again && next !== again && <p className="lg-mismatch">Les deux saisies ne correspondent pas.</p>}
      <button className="lg-submit" disabled={busy || !valid}>
        <Icon name={busy ? "LoaderCircle" : "Check"} size={16} /> {busy ? "Enregistrement…" : "Enregistrer le mot de passe"}
      </button>
      {onCancel && (
        <button type="button" className="lg-cancel" onClick={onCancel}>
          {cancelLabel}
        </button>
      )}
    </form>
  );
}

/** Première connexion d'un compte local : le mot de passe provisoire doit être remplacé. */
export function ChangePassword({ current, onDone, onCancel }: { current?: string; onDone: () => void; onCancel: () => void }) {
  const [email, setEmail] = useState<string>();
  useEffect(() => {
    api.get("/auth/me").then((m) => setEmail(m.username)).catch(() => {});
  }, []);
  return (
    <Shell>
      <div className="lg-card">
        <h2>Choisissez votre mot de passe</h2>
        <p className="lg-muted">Votre mot de passe actuel est provisoire. Remplacez-le pour accéder à DynMapSI{email ? ` (${email})` : ""}.</p>
        <ChangePasswordForm current={current} email={email} onDone={onDone} onCancel={onCancel} cancelLabel="Se déconnecter" />
      </div>
    </Shell>
  );
}

// =====================================================================
// Invité : connecté, sans aucun accès. Il voit seulement cette page, dit ce
// dont il a besoin, et attend qu'un administrateur lui donne un rôle.
// =====================================================================
const NEEDS: [string, string][] = [
  ["declarer", "Déclarer les outils de ma direction"],
  ["consulter", "Consulter la cartographie"],
  ["infra", "Équipe infrastructure"],
  ["dev", "Équipe développement"],
  ["support", "Support, arrivées"],
  ["autre", "Autre"],
];
export function GuestHome({ onRefresh, onLogout }: { onRefresh: () => void; onLogout: () => void }) {
  const [me, setMe] = useState<any>();
  const [need, setNeed] = useState("declarer");
  const [direction, setDirection] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get("/auth/me").then(setMe).catch(() => {});
  }, []);
  const sent = me?.access_request;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(undefined);
    try {
      const r = await api.post("/auth/access-request", { need, direction, note });
      setMe({ ...me, access_request: r.access_request });
    } catch (x: any) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell>
      <div className="lg-card">
        <h2>Bonjour{me?.display_name ? ` ${String(me.display_name).split(" ")[0]}` : ""}</h2>
        <p className="lg-muted">
          Votre connexion à DynMapSI est bien enregistrée, mais vous n'avez pas encore d'accès. <b>Un administrateur a été prévenu</b> et va vous ajouter avec les droits qui conviennent.
        </p>
        {sent ? (
          <div className="guest-sent">
            <b>Demande envoyée le {new Date(sent.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</b>
            <span className="lg-muted">
              {NEEDS.find(([k]) => k === sent.need)?.[1] || sent.need}
              {sent.direction ? ` · ${sent.direction}` : ""}
            </span>
            <button type="button" className="linkbtn" onClick={() => setMe({ ...me, access_request: null })}>
              Modifier ma demande
            </button>
          </div>
        ) : (
          <form className="lg-form" onSubmit={send}>
            <label>
              <span>Pour aller plus vite, dites-nous ce dont vous avez besoin</span>
              <div className="guest-needs">
                {NEEDS.map(([k, l]) => (
                  <button key={k} type="button" className={`btn btn-sm ${need === k ? "btn-primary" : ""}`} onClick={() => setNeed(k)}>
                    {l}
                  </button>
                ))}
              </div>
            </label>
            <label>
              <span>Votre direction ou service</span>
              <input value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="ex. Finance, Logistique, Commerce détail" />
            </label>
            <label>
              <span>Précisions (facultatif)</span>
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. référent des outils RH, demandé par mon manager" />
            </label>
            {err && <div className="lg-err">{err}</div>}
            <button className="lg-submit" disabled={busy}>
              Envoyer ma demande
            </button>
          </form>
        )}
        <div className="row gap-s" style={{ marginTop: 14, justifyContent: "space-between" }}>
          <button type="button" className="linkbtn" onClick={onRefresh}>
            Vérifier si mon accès est prêt
          </button>
          <button type="button" className="linkbtn" onClick={onLogout}>
            Se déconnecter
          </button>
        </div>
      </div>
    </Shell>
  );
}
