import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import Login, { ChangePassword, GuestHome } from "./pages/Login";
import { DEMO, api } from "./api";
import { useStore } from "./model/store";
import "./styles.css";

function Root() {
  const [state, setState] = useState<"loading" | "login" | "password" | "guest" | "app" | "error">(DEMO ? "app" : "loading");
  const [typed, setTyped] = useState("");
  const bootstrap = useStore((s) => s.bootstrap);
  const start = async () => {
    try {
      const me = await api.get("/auth/me");
      if (me?.must_change) return setState("password");
      // Invité : aucune donnée, seulement la page d'attente
      if (me?.role === "guest") return setState("guest");
      await bootstrap();
      if (location.pathname === "/login") history.replaceState(null, "", "/");
      setState("app");
    } catch (e: any) {
      setState(e?.status === 401 ? "login" : "error");
    }
  };
  useEffect(() => {
    if (DEMO) return;
    start();
    const h = () => setState("login");
    const pw = () => setState("password");
    const pending = () => setState("guest");
    window.addEventListener("dynsi:pending", pending);
    window.addEventListener("dynsi:unauthorized", h);
    window.addEventListener("dynsi:password", pw);
    return () => {
      window.removeEventListener("dynsi:unauthorized", h);
      window.removeEventListener("dynsi:password", pw);
      window.removeEventListener("dynsi:pending", pending);
    };
  }, []);
  if (state === "loading") return <div className="loading">Chargement de DynMapSI…</div>;
  if (state === "error") return <div className="loading">Service indisponible. <button className="linkbtn" onClick={start}>Réessayer</button></div>;
  if (state === "login") return <Login onLogged={(pwd) => (setTyped(pwd || ""), start())} />;
  if (state === "guest") return <GuestHome onRefresh={start} onLogout={() => api.post("/auth/logout").finally(() => setState("login"))} />;
  if (state === "password") return <ChangePassword current={typed} onDone={() => (setTyped(""), start())} onCancel={() => api.post("/auth/logout").finally(() => setState("login"))} />;
  return <App />;
}

createRoot(document.getElementById("root")!).render(<Root />);
