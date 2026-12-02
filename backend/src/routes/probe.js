// =====================================================================
// Sondes de découverte (cadrage avec Lionel) : un script lancé sur chaque
// serveur ou VM envoie ce qu'il voit. Rien n'entre directement dans le
// référentiel : tout arrive dans la file « À qualifier » de la Découverte.
// Authentification par jeton (PROBE_TOKEN), sans session ni cookie.
// =====================================================================
import express from "express";
import crypto from "node:crypto";
import { q, tx } from "../db.js";
import { config } from "../config.js";

export const probeRouter = express.Router();

const s = (v, max = 200) => (v === undefined || v === null || v === "" ? undefined : String(v).slice(0, max));
const n = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : undefined);
const tokenOk = (got) => {
  const want = config.connectors.probeToken;
  if (!want || !got) return false;
  const a = Buffer.from(String(got)), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

probeRouter.post("/", express.json({ limit: "2mb" }), async (req, res) => {
  if (!tokenOk((req.get("Authorization") || "").replace(/^Bearer\s+/i, ""))) return res.status(401).json({ error: "Jeton de sonde invalide" });
  const b = req.body || {};
  const hostname = s(b.hostname, 120)?.toLowerCase();
  if (!hostname || !/^[a-z0-9][a-z0-9.-]*$/.test(hostname)) return res.status(400).json({ error: "Nom d'hôte invalide" });
  const host = {
    hostname,
    ip: s(b.ip, 60),
    os: s(b.os, 120),
    virtual: b.virtual === true,
    cpuCores: n(b.cpuCores),
    ramGb: n(b.ramGb),
    diskGb: n(b.diskGb),
  };
  const software = (Array.isArray(b.software) ? b.software : []).slice(0, 800).map((x) => ({ name: s(x?.name, 150), version: s(x?.version, 60), publisher: s(x?.publisher, 120) })).filter((x) => x.name);
  const conns = (Array.isArray(b.connections) ? b.connections : []).slice(0, 500).map((x) => ({ remote: s(x?.remote, 120), port: Number.isInteger(x?.port) ? x.port : undefined, process: s(x?.process, 80) })).filter((x) => x.remote && x.port);
  const listening = (Array.isArray(b.listening) ? b.listening : []).slice(0, 200).map((x) => ({ port: Number.isInteger(x?.port) ? x.port : undefined, process: s(x?.process, 80) })).filter((x) => x.port);

  const known = (await q("SELECT lower(name) n, lower(coalesce(fields->>'hostname','')) h, lower(coalesce(fields->>'ip','')) ip FROM entity WHERE type IN ('application','infra')")).rows;
  const isKnown = (label, h, ip) => known.some((k) => k.n === label.toLowerCase() || (h && (k.h === h || k.n === h.split(".")[0])) || (ip && k.ip === ip));
  const items = [];
  items.push({
    kind: "vm",
    label: hostname,
    data: {
      hostname,
      ip: host.ip,
      detail: [host.virtual ? "Machine virtuelle" : "Serveur", host.os, host.cpuCores !== undefined ? `${host.cpuCores} cœurs` : "", host.ramGb !== undefined ? `${host.ramGb} Go de mémoire` : "", host.diskGb !== undefined ? `${host.diskGb} Go de disque` : "", listening.length ? `ports ouverts : ${listening.slice(0, 12).map((l) => l.port).join(", ")}` : ""].filter(Boolean).join(" · "),
      capacity: { virtual: host.virtual, cpuCores: host.cpuCores, ramGb: host.ramGb, diskGb: host.diskGb, os: host.os },
      lastActivity: new Date().toISOString(),
      signal: isKnown(hostname, hostname, host.ip) ? undefined : "orpheline",
    },
  });
  for (const sw of software)
    items.push({ kind: "logiciel", label: `${sw.name} sur ${hostname}`, data: { hostname, detail: [sw.version && `Version ${sw.version}`, sw.publisher && `éditeur ${sw.publisher}`].filter(Boolean).join(" · "), signal: isKnown(sw.name) ? undefined : "shadow-it" } });
  for (const c of conns)
    items.push({ kind: "flux", label: `${hostname} → ${c.remote}:${c.port}`, data: { sourceHost: hostname, targetHost: c.remote, port: c.port, detail: c.process ? `Processus ${c.process}` : undefined, signal: "inconnu" } });

  let created = 0;
  await tx(async (c) => {
    for (const it of items) {
      const r = await c.query(
        `INSERT INTO discovery_item (id, source_id, kind, label, data) VALUES ($1,'src-sonde',$2,$3,$4)
         ON CONFLICT (source_id, label) DO UPDATE SET data=EXCLUDED.data, last_seen=now() RETURNING (xmax = 0) AS inserted`,
        ["dsc-" + crypto.randomBytes(6).toString("hex"), it.kind, it.label.slice(0, 300), JSON.parse(JSON.stringify(it.data))]
      );
      if (r.rows[0].inserted) created++;
    }
    await c.query("UPDATE discovery_source SET last_run=now(), last_error=NULL WHERE id='src-sonde'");
    await c.query("INSERT INTO audit_log (username, action, target_type, target_label, detail, ip) VALUES ('Sonde','découverte','source',$1,$2,$3)", [hostname, { text: `${items.length} élément(s) remonté(s), ${created} nouveau(x)` }, req.ip]);
  });
  res.json({ ok: true, items: items.length, created });
});
