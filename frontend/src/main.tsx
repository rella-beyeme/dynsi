import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import Login, { ChangePassword } from "./pages/Login";
import { DEMO, api } from "./api";
import { useStore } from "./model/store";
import "./styles.css";

function Root() {
  const [state, setState] = useState<"loading" | "login" | "password" | "app" | "error">(DEMO ? "app" : "loading");
  const [typed, setTyped] = useState("");
  const bootstrap = useStore((s) => s.bootstrap);
  const start = async () => {
    try {
      const me = await api.get("/auth/me");
      if (me?.must_change) return setState("password");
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
    window.addEventListener("dynsi:unauthorized", h);
    window.addEventListener("dynsi:password", pw);
    return () => {
      window.removeEventListener("dynsi:unauthorized", h);
      window.removeEventListener("dynsi:password", pw);
    };
  }, []);
  if (state === "loading") return <div className="loading">Chargement de DynMapSI…</div>;
  if (state === "error") return <div className="loading">Service indisponible. <button className="linkbtn" onClick={start}>Réessayer</button></div>;
  if (state === "login") return <Login onLogged={(pwd) => (setTyped(pwd || ""), start())} />;
  if (state === "password") return <ChangePassword current={typed} onDone={() => (setTyped(""), start())} onCancel={() => api.post("/auth/logout").finally(() => setState("login"))} />;
  return <App />;
}

createRoot(document.getElementById("root")!).render(<Root />);
