import express from "express";
import rateLimit from "express-rate-limit";
import { config } from "../config.js";
import { audit } from "../audit.js";
import { q } from "../db.js";
import * as entra from "./entra.js";
import * as ldap from "./ldap.js";
import { upsertUser, sessionUser } from "./users.js";

export const authRouter = express.Router();

// 10 essais par compte et par poste en 15 min : un compte attaqué n'est pas bloqué pour tout le monde
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.login || req.body?.username || "").toLowerCase().slice(0, 100)}`,
  message: { error: "Trop de tentatives. Réessayez dans quelques minutes." },
});

function openSession(req, user) {
  return new Promise((resolve, reject) => {
    // Nouvel identifiant de session à chaque connexion (anti-fixation)
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.user = sessionUser(user);
      req.session.save((e) => (e ? reject(e) : resolve()));
    });
  });
}

authRouter.get("/providers", (req, res) => {
  res.json({ entra: config.entra.enabled, ad: config.ldap.enabled, dev: config.devLogin, adDomain: config.ldap.domain || null });
});

authRouter.get("/me", (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: "Non connecté" });
  res.json(req.session.user);
});

// ---- Entra ID (SSO Windows / Microsoft 365) ----
authRouter.get("/entra/login", async (req, res, next) => {
  if (!config.entra.enabled) return res.status(404).end();
  try {
    const url = await entra.buildLoginUrl(req.session);
    req.session.save(() => res.redirect(url));
  } catch (e) {
    next(e);
  }
});

authRouter.get("/entra/callback", async (req, res) => {
  try {
    const profile = await entra.handleCallback(req.session, req.query);
    const { user, error } = await upsertUser(profile);
    if (error) {
      await audit(req, "login_refused", "app_user", null, { username: profile.username, source: "entra", motif: error });
      return res.redirect(`/login?error=${encodeURIComponent(error)}`);
    }
    await openSession(req, user);
    await audit(req, "login", "app_user", user.id, { source: "entra" }, user.display_name);
    res.redirect("/");
  } catch (e) {
    console.error("[entra]", e.message);
    await audit(req, "login_failed", null, null, { source: "entra", motif: e.message });
    res.redirect(`/login?error=${encodeURIComponent("Connexion Microsoft impossible : " + e.message)}`);
  }
});

// ---- Active Directory local (LDAPS) ----
authRouter.post("/ad/login", loginLimiter, async (req, res) => {
  if (!config.ldap.enabled) return res.status(404).end();
  const { username, password } = req.body || {};
  try {
    const profile = await ldap.authenticate(username, password);
    const { user, error } = await upsertUser(profile);
    if (error) {
      await audit(req, "login_refused", "app_user", null, { username: profile.username, source: "ad", motif: error });
      return res.status(403).json({ error });
    }
    await openSession(req, user);
    await audit(req, "login", "app_user", user.id, { source: "ad" }, user.display_name);
    res.json(req.session.user);
  } catch (e) {
    console.error("[ldap]", e.message);
    await audit(req, "login_failed", null, null, { username: String(username || "").slice(0, 128), source: "ad", motif: e.message });
    const msg = /incorrect|désactivé|requis|invalide/.test(e.message) ? e.message : "Annuaire AD injoignable. Contactez la DSI.";
    res.status(401).json({ error: msg });
  }
});

// ---- Connexion de démonstration (jamais en production) ----
authRouter.post("/dev/login", async (req, res) => {
  if (!config.devLogin) return res.status(404).end();
  const role = ["admin", "editor", "business", "declarant", "reader"].includes(req.body?.role) ? req.body.role : "reader";
  const names = { admin: "Rémi (Méthodes & Process)", editor: "Raphaël (Infrastructure)", business: "Contributeur Qualité", declarant: "Référent GazElec (déclarant)", reader: "Lecteur" };
  const r = await q(
    `INSERT INTO app_user (username, auth_source, display_name, role, last_login_at) VALUES ($1,'dev',$2,$3, now())
     ON CONFLICT (auth_source, username) DO UPDATE SET role=EXCLUDED.role, last_login_at=now() RETURNING *`,
    [`demo.${role}`, names[role], role]
  );
  await openSession(req, r.rows[0]);
  await audit(req, "login", "app_user", r.rows[0].id, { source: "dev" }, names[role]);
  res.json(req.session.user);
});

authRouter.post("/logout", async (req, res) => {
  await audit(req, "logout", "app_user", req.session.user?.id);
  req.session.destroy(() => {
    res.clearCookie("dynsi.sid");
    res.json({ ok: true });
  });
});
