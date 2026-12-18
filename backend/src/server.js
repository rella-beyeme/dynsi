import { applyOrgRef } from "./orgfix.js";
import express from "express";
import session from "express-session";
import pgSession from "connect-pg-simple";
import helmet from "helmet";
import { config, checkConfig } from "./config.js";
import { pool, migrate, waitForDb } from "./db.js";
import { seed } from "./seed.js";
import { authRouter } from "./auth/routes.js";
import { dataRouter } from "./routes/data.js";
import { adminRouter } from "./routes/admin.js";
import { probeRouter } from "./routes/probe.js";
import { csrf, requireAuth } from "./security.js";
import { maintenanceGuard, publicStatus, setMaintenance } from "./maintenance.js";
import { scheduleConnectors, syncSourceFlags } from "./connectors/index.js";

const errors = checkConfig();
if (errors.length) {
  console.error("[config] " + errors.join("\n[config] "));
  process.exit(1);
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", config.trustProxy); // nombre de relais devant l'API : nginx (1) + Caddy (2)
app.use(helmet({ contentSecurityPolicy: false })); // CSP posée par nginx pour le front
app.use(express.json({ limit: "20mb" })); // schémas Excalidraw volumineux

const PgStore = pgSession(session);
app.use(
  session({
    name: "dynsi.sid",
    store: new PgStore({ pool, tableName: "session", createTableIfMissing: false, pruneSessionInterval: 15 * 60 }),
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { httpOnly: true, secure: config.secureCookie, sameSite: "lax", maxAge: config.sessionHours * 3600 * 1000 },
  })
);

app.get("/healthz", (req, res) => res.json({ ok: true }));
// Sondes de découverte : jeton dédié, sans session (avant le contrôle CSRF et l'authentification)
app.use("/api/probe", probeRouter);
app.use("/auth", csrf, authRouter);
// État de la maintenance : lu sans être connecté, par la page de maintenance
app.get("/api/maintenance", publicStatus);
app.use("/api", csrf, requireAuth);
app.put("/api/admin/maintenance", (req, res, next) => (["admin", "superadmin"].includes(req.session.user.role) ? next() : res.status(403).json({ error: "Droits insuffisants" })), setMaintenance);
// Pendant une maintenance, seules les personnes administratrices passent
app.use("/api", maintenanceGuard);
app.use("/api/admin", adminRouter);
app.use("/api", dataRouter);

app.use((err, req, res, next) => {
  console.error("[api]", err.status || 500, err.message);
  res.status(err.status || 500).json({ error: err.status ? err.message : "Erreur interne. L'incident a été journalisé." });
});

await waitForDb();
await migrate();
await seed();
// Directions et départements : liste validée le 8 décembre (doublons fusionnés une fois)
await applyOrgRef();
await syncSourceFlags();
scheduleConnectors();
app.listen(config.port, () => {
  console.log(`[DynMapSI] API sur le port ${config.port} — comptes locaux : ${config.localAuth ? "oui" : "non"}, Entra ID : ${config.entra.enabled ? "oui" : "non"}, AD : ${config.ldap.enabled ? "oui" : "non"}${config.devLogin ? ", connexion de démo ACTIVE" : ""}`);
});
