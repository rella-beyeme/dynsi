import express from "express";
import rateLimit from "express-rate-limit";
import { config } from "../config.js";
import { PRESETS } from "../scopes.js";
import { audit } from "../audit.js";
import { q } from "../db.js";
import * as entra from "./entra.js";
import * as ldap from "./ldap.js";
import { upsertUser, sessionUser } from "./users.js";
import { verifyPassword, hashPassword, passwordProblem, LOCK_AFTER, LOCK_MINUTES } from "./password.js";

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
  res.json({ entra: config.entra.enabled, ad: config.ldap.enabled, local: config.localAuth, dev: config.devLogin, adDomain: config.ldap.domain || null, instance: config.instanceLabel || null });
});

authRouter.get("/me", async (req, res) => {
  const s = req.session.user;
  if (!s) return res.status(401).json({ error: "Non connecté" });
  // Rôle et périmètres relus en base : un changement fait par un administrateur s'applique au rechargement
  const u = (await q("SELECT * FROM app_user WHERE id=$1", [s.id]).catch(() => ({ rows: [] }))).rows[0];
  if (u?.active) Object.assign(s, { role: u.role, scopes: sessionUser(u).scopes });
  res.json(u?.role === "guest" ? { ...s, access_request: u.access_request || null } : s);
});

/**
 * Invité : il précise ce dont il a besoin ; les administrateurs le voient dans
 * Paramètres → Utilisateurs & droits (et l'alerte du tableau de bord).
 */
const NEEDS = ["declarer", "consulter", "infra", "dev", "support", "autre"];
authRouter.post("/access-request", async (req, res) => {
  const s = req.session.user;
  if (!s) return res.status(401).json({ error: "Non connecté" });
  const u = (await q("SELECT * FROM app_user WHERE id=$1 AND active", [s.id])).rows[0];
  if (!u || u.role !== "guest") return res.status(400).json({ error: "Vous avez déjà un accès" });
  const b = req.body || {};
  const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const request = { need: NEEDS.includes(b.need) ? b.need : "autre", direction: str(b.direction, 120), note: str(b.note, 500), at: new Date().toISOString() };
  await q("UPDATE app_user SET access_request=$2 WHERE id=$1", [u.id, request]);
  await audit(req, "demande d'accès", "app_user", u.id, { text: `${request.need}${request.direction ? ` · ${request.direction}` : ""}${request.note ? ` · ${request.note}` : ""}` }, u.display_name || u.username);
  res.json({ ok: true, access_request: request });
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
    const { user, error, invite } = await upsertUser(profile);
    if (error) {
      await audit(req, "login_refused", "app_user", null, { username: profile.username, source: "entra", motif: error });
      return res.redirect(`/login?error=${encodeURIComponent(error)}`);
    }
    await openSession(req, user);
    if (invite) await audit(req, "droits", "app_user", user.id, { text: `Accès préparé par ${invite.created_by} appliqué à la première connexion : rôle ${invite.role}`, invite: invite.id }, user.display_name);
    await audit(req, "login", "app_user", user.id, { source: "entra" }, user.display_name);
    res.redirect("/");
  } catch (e) {
    console.error("[entra]", e.message);
    await audit(req, "login_failed", null, null, { source: "entra", motif: e.message });
    res.redirect(`/login?error=${encodeURIComponent("Connexion Microsoft impossible : " + e.message)}`);
  }
});

// ---- Formulaire unique : compte local (e-mail) puis, sinon, Active Directory ----
const GENERIC = "Identifiant ou mot de passe incorrect.";
authRouter.post("/login", loginLimiter, async (req, res) => {
  const login = String(req.body?.login || "").trim().slice(0, 200);
  const password = String(req.body?.password || "");
  if (!login || !password) return res.status(400).json({ error: "Identifiant et mot de passe requis." });

  const local = config.localAuth ? (await q("SELECT * FROM app_user WHERE auth_source='local' AND lower(username)=lower($1)", [login])).rows[0] : null;
  if (local || (config.localAuth && !config.ldap.enabled)) return localLogin(req, res, local, login, password);
  if (config.ldap.enabled) return adLogin(req, res, login, password);
  return res.status(401).json({ error: GENERIC });
});

async function localLogin(req, res, u, login, password) {
  // Calcul fait même si le compte n'existe pas : même durée de réponse
  const ok = await verifyPassword(password, u?.password_hash);
  const fail = async (motif, msg = GENERIC, status = 401) => {
    await audit(req, "login_failed", "app_user", u?.id ?? null, { username: login, source: "local", motif }, u?.display_name || login);
    return res.status(status).json({ error: msg });
  };
  if (!u) return fail("compte inconnu");
  if (u.locked_until && new Date(u.locked_until) > new Date()) {
    const min = Math.ceil((new Date(u.locked_until) - Date.now()) / 60000);
    return fail("compte verrouillé", `Compte verrouillé après plusieurs erreurs. Réessayez dans ${min} min ou demandez une réinitialisation.`, 423);
  }
  if (!ok) {
    const n = u.failed_logins + 1;
    const lock = n >= LOCK_AFTER;
    await q("UPDATE app_user SET failed_logins=$2, locked_until=$3 WHERE id=$1", [u.id, lock ? 0 : n, lock ? new Date(Date.now() + LOCK_MINUTES * 60000) : null]);
    if (lock) await audit(req, "verrouillage", "app_user", u.id, { username: u.username, text: `${LOCK_AFTER} erreurs : verrouillé ${LOCK_MINUTES} min` }, u.display_name || u.username);
    return fail("mot de passe incorrect");
  }
  if (!u.active) return fail("compte désactivé", "Compte désactivé dans DynMapSI. Contactez la DSI.", 403);
  const fresh = (await q("UPDATE app_user SET failed_logins=0, locked_until=NULL, last_login_at=now() WHERE id=$1 RETURNING *", [u.id])).rows[0];
  await openSession(req, fresh);
  await audit(req, "login", "app_user", u.id, { source: "local" }, u.display_name || u.username);
  res.json(req.session.user);
}

/** Changement de mot de passe (obligatoire à la première connexion d'un compte local). */
authRouter.post("/password", loginLimiter, async (req, res) => {
  const s = req.session?.user;
  if (!s) return res.status(401).json({ error: "Non connecté" });
  const u = (await q("SELECT * FROM app_user WHERE id=$1 AND auth_source='local' AND active", [s.id])).rows[0];
  if (!u) return res.status(400).json({ error: "Seuls les comptes locaux ont un mot de passe DynMapSI." });
  const { current, next } = req.body || {};
  if (!(await verifyPassword(current, u.password_hash))) {
    await audit(req, "password_failed", "app_user", u.id, { text: "Mot de passe actuel incorrect" }, u.display_name || u.username);
    return res.status(400).json({ error: "Le mot de passe actuel est incorrect." });
  }
  const problem = passwordProblem(next, u.username);
  if (problem) return res.status(400).json({ error: problem });
  if (await verifyPassword(next, u.password_hash)) return res.status(400).json({ error: "Choisissez un mot de passe différent de l'actuel." });
  const fresh = (await q("UPDATE app_user SET password_hash=$2, must_change_password=false, password_changed_at=now() WHERE id=$1 RETURNING *", [u.id, await hashPassword(next)])).rows[0];
  // Les autres sessions ouvertes avec l'ancien mot de passe sont fermées
  await q(`DELETE FROM "session" WHERE sess->'user'->>'id' = $1 AND sid <> $2`, [String(u.id), req.sessionID]);
  req.session.user = sessionUser(fresh);
  await audit(req, "password_changed", "app_user", u.id, { text: "Mot de passe changé" }, u.display_name || u.username);
  req.session.save(() => res.json(req.session.user));
});

// ---- Active Directory local (LDAPS) ----
authRouter.post("/ad/login", loginLimiter, async (req, res) => {
  if (!config.ldap.enabled) return res.status(404).end();
  const { username, password } = req.body || {};
  return adLogin(req, res, username, password);
});

async function adLogin(req, res, username, password) {
  try {
    const profile = await ldap.authenticate(username, password);
    const { user, error, invite } = await upsertUser(profile);
    if (error) {
      await audit(req, "login_refused", "app_user", null, { username: profile.username, source: "ad", motif: error });
      return res.status(403).json({ error });
    }
    await openSession(req, user);
    if (invite) await audit(req, "droits", "app_user", user.id, { text: `Accès préparé par ${invite.created_by} appliqué à la première connexion : rôle ${invite.role}`, invite: invite.id }, user.display_name);
    await audit(req, "login", "app_user", user.id, { source: "ad" }, user.display_name);
    res.json(req.session.user);
  } catch (e) {
    console.error("[ldap]", e.message);
    await audit(req, "login_failed", null, null, { username: String(username || "").slice(0, 128), source: "ad", motif: e.message });
    const msg = /incorrect|désactivé|requis|invalide/.test(e.message) ? e.message : "Annuaire AD injoignable. Contactez la DSI.";
    res.status(401).json({ error: msg });
  }
}

// ---- Connexion de démonstration (jamais en production) ----
authRouter.post("/dev/login", async (req, res) => {
  if (!config.devLogin) return res.status(404).end();
  const role = ["superadmin", "admin", "editor", "business", "declarant", "guest"].includes(req.body?.role) ? req.body.role : "guest";
  const preset = role === "declarant" && PRESETS[req.body?.preset] ? req.body.preset : "";
  const names = { superadmin: "Super administrateur (démo)", admin: "Rémi (Méthodes & Process)", editor: "Raphaël (DSI)", business: "Contributeur Qualité", declarant: "Référent GazElec (déclarant)", guest: "Nouvel arrivant (invité)" };
  const presetNames = { infra: "Lionel (déclarant infra)", dev: "Équipe dev (déclarant)", support: "Support (déclarant arrivées)", manager: "Manager (déclarant pilotage)" };
  const r = await q(
    `INSERT INTO app_user (username, auth_source, display_name, role, scopes, last_login_at) VALUES ($1,'dev',$2,$3,$4, now())
     ON CONFLICT (auth_source, username) DO UPDATE SET role=EXCLUDED.role, scopes=EXCLUDED.scopes, last_login_at=now() RETURNING *`,
    [`demo.${role}${preset ? "." + preset : ""}`, presetNames[preset] || names[role], role, preset ? PRESETS[preset] : {}]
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
