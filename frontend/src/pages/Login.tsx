import React, { useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../ui/kit";

interface Providers {
  entra: boolean;
  ad: boolean;
  dev: boolean;
  adDomain: string | null;
}

export default function Login({ onLogged }: { onLogged: () => void }) {
  const [p, setP] = useState<Providers | null>(null);
  const [user, setUser] = useState("");
  const [pwd, setPwd] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(() => new URLSearchParams(location.search).get("error") || "");

  useEffect(() => {
    api.get("/auth/providers").then(setP).catch(() => setErr("Service indisponible. Réessayez dans un instant."));
  }, []);

  const adLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api.post("/auth/ad/login", { username: user, password: pwd });
      history.replaceState(null, "", "/");
      onLogged();
    } catch (x: any) {
      setErr(x.message);
      setPwd("");
    } finally {
      setBusy(false);
    }
  };
  const dev = async (role: string) => {
    await api.post("/auth/dev/login", { role });
    history.replaceState(null, "", "/");
    onLogged();
  };

  return (
    <div className="login">
      <div className="login-card">
        <img src="/logo.png" alt="Dyneff" className="login-logo" />
        <h1>
          Dyn<b>SI</b>
        </h1>
        <p className="muted">Cartographie du système d'information</p>
        {err && (
          <div className="callout err">
            <Icon name="CircleAlert" /> {err}
          </div>
        )}
        {p?.entra && (
          <a className="btn btn-ms" href="/auth/entra/login">
            <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden>
              <rect x="1" y="1" width="9" height="9" fill="#f25022" />
              <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
              <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
              <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
            </svg>
            Se connecter avec Microsoft
          </a>
        )}
        {p?.entra && p?.ad && <div className="login-sep">ou avec votre compte Windows</div>}
        {p?.ad && (
          <form onSubmit={adLogin} className="stack-s">
            <label>
              Identifiant
              <input autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} placeholder={p.adDomain ? `${p.adDomain}\\identifiant` : "identifiant"} required />
            </label>
            <label>
              Mot de passe
              <input type="password" autoComplete="current-password" value={pwd} onChange={(e) => setPwd(e.target.value)} required />
            </label>
            <button className="btn btn-primary" disabled={busy}>
              <Icon name={busy ? "LoaderCircle" : "Lock"} /> {busy ? "Vérification…" : "Connexion Active Directory"}
            </button>
          </form>
        )}
        {p?.dev && (
          <div className="login-dev">
            <div className="muted small">Connexion de démonstration (désactivée en production)</div>
            <div className="row wrap gap-s">
              {[
                ["admin", "Administrateur"],
                ["editor", "Contributeur"],
                ["business", "Contributeur métier"],
                ["declarant", "Déclarant"],
                ["reader", "Lecteur"],
              ].map(([r, l]) => (
                <button key={r} className="btn btn-sm" onClick={() => dev(r)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        )}
        {p && !p.entra && !p.ad && !p.dev && <div className="callout warn">Aucune méthode de connexion n'est configurée (voir .env).</div>}
        <p className="muted small login-foot">Accès réservé aux collaborateurs Dyneff. Chaque connexion est journalisée.</p>
      </div>
    </div>
  );
}
