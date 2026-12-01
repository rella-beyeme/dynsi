// =====================================================================
// Connecteurs de découverte. Chaque connecteur renvoie des éléments
// { kind, label, data } ; ils alimentent la file « À qualifier ».
// Les appels sont écrits d'après la documentation des éditeurs :
// à valider sur vos instances lors de la mise en service.
// =====================================================================
import https from "node:https";
import crypto from "node:crypto";
import { q } from "../db.js";
import { config } from "../config.js";
import { listServers } from "../auth/ldap.js";

const C = config.connectors;

async function http(url, { method = "GET", headers = {}, body, tlsVerify = true } = {}) {
  const agent = url.startsWith("https") && !tlsVerify ? new https.Agent({ rejectUnauthorized: false }) : undefined;
  // fetch natif de Node : l'agent personnalisé passe par undici dispatcher, on se rabat sur https pour le cas non vérifié
  if (agent) {
    return new Promise((resolve, reject) => {
      const u = new URL(url);
      const r = https.request({ method, hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers, agent }, (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => (res.statusCode >= 400 ? reject(new Error(`${res.statusCode} ${url}`)) : resolve(d ? JSON.parse(d) : null)));
      });
      r.on("error", reject);
      if (body) r.write(body);
      r.end();
    });
  }
  const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

// ---- vCenter (API REST vSphere 7+) ----
async function vcenter() {
  const { url, user, password, tlsVerify } = C.vcenter;
  if (!url) throw new Error("VCENTER_URL non configuré");
  const auth = "Basic " + Buffer.from(`${user}:${password}`).toString("base64");
  const token = await http(`${url}/api/session`, { method: "POST", headers: { Authorization: auth }, tlsVerify });
  const vms = await http(`${url}/api/vcenter/vm`, { headers: { "vmware-api-session-id": token }, tlsVerify });
  return (vms || []).map((v) => ({
    kind: "vm",
    label: v.name,
    data: { hostname: v.name, detail: `${v.power_state === "POWERED_ON" ? "Allumée" : "Éteinte"} · ${v.cpu_count ?? "?"} vCPU / ${v.memory_size_MiB ? Math.round(v.memory_size_MiB / 1024) + " Go" : "?"}`, power: v.power_state },
  }));
}

// ---- Microsoft Graph : applications détectées par Intune ----
async function graphApps() {
  const { tenantId, clientId, clientSecret, minDevices } = C.graph;
  if (!clientId) throw new Error("GRAPH_CLIENT_ID non configuré");
  const tok = await http(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }).toString(),
  });
  const out = [];
  let next = "https://graph.microsoft.com/v1.0/deviceManagement/detectedApps?$top=500";
  while (next && out.length < 20000) {
    const page = await http(next, { headers: { Authorization: `Bearer ${tok.access_token}` } });
    for (const a of page.value || []) if ((a.deviceCount || 0) >= minDevices) out.push({ kind: "logiciel", label: a.displayName, data: { installs: a.deviceCount, detail: `Version ${a.version || "?"} · éditeur ${a.publisher || "?"}` } });
    next = page["@odata.nextLink"];
  }
  return out;
}

// ---- Darktrace : équipements observés (signature HMAC-SHA1) ----
async function darktrace() {
  const { url, publicToken, privateToken, tlsVerify } = C.darktrace;
  if (!url) throw new Error("DARKTRACE_URL non configuré");
  const call = (path) => {
    const date = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
    const sig = crypto.createHmac("sha1", privateToken).update(`${path}\n${publicToken}\n${date}`).digest("hex");
    return http(url + path, { headers: { "DTAPI-Token": publicToken, "DTAPI-Date": date, "DTAPI-Signature": sig }, tlsVerify });
  };
  const devices = (await call("/devices")) || [];
  return devices
    .filter((d) => d.ip)
    .map((d) => ({ kind: "équipement", label: d.hostname || d.ip, data: { hostname: d.hostname, ip: d.ip, detail: `${d.typename || "Équipement"}${d.os ? " · " + d.os : ""}${d.vendor ? " · " + d.vendor : ""}`, lastActivity: d.lastSeen ? new Date(d.lastSeen).toISOString() : undefined } }));
}

// ---- n8n : workflows (traitements de données) ----
async function n8n() {
  const { url, apiKey } = C.n8n;
  if (!url) throw new Error("N8N_URL non configuré");
  const r = await http(`${url}/api/v1/workflows?limit=250`, { headers: { "X-N8N-API-KEY": apiKey } });
  return (r?.data || []).map((w) => ({
    kind: "traitement-etl",
    label: `Workflow n8n « ${w.name} »`,
    data: { detail: `${w.active ? "Actif" : "Inactif"} · ${(w.nodes || []).length} nœuds : ${[...new Set((w.nodes || []).map((n) => String(n.type).split(".").pop()))].slice(0, 8).join(", ")}` },
  }));
}

// ---- Active Directory : serveurs (objets ordinateur) ----
async function adServers() {
  const rows = await listServers();
  return rows.map((c) => {
    const lastLogon = c.lastLogonTimestamp ? new Date(Number(BigInt(c.lastLogonTimestamp) / 10000n - 11644473600000n)) : null;
    const stale = lastLogon && Date.now() - lastLogon.getTime() > 90 * 864e5;
    return { kind: "vm", label: String(c.cn), data: { hostname: c.dNSHostName, detail: `${c.operatingSystem || ""} ${c.operatingSystemVersion || ""}`.trim(), lastActivity: lastLogon?.toISOString(), signal: stale ? "orpheline" : /2008|2012/.test(String(c.operatingSystem)) ? "obsolète" : undefined } };
  });
}

const CONNECTORS = { "src-vcenter": vcenter, "src-edr": graphApps, "src-ndr": darktrace, "src-etl": n8n, "src-ad": adServers };

/** Lance un connecteur, enregistre les éléments et signale ceux absents du référentiel. */
export async function runConnector(sourceId) {
  const fn = CONNECTORS[sourceId];
  if (!fn) throw Object.assign(new Error("Aucun connecteur automatique pour cette source (import manuel)"), { status: 400 });
  try {
    const items = await fn();
    const known = (await q("SELECT lower(name) n, lower(coalesce(fields->>'hostname','')) h, lower(coalesce(fields->>'ip','')) ip FROM entity WHERE type IN ('application','infra')")).rows;
    const isKnown = (it) => {
      const l = it.label.toLowerCase(), h = String(it.data.hostname || "").toLowerCase(), ip = String(it.data.ip || "");
      return known.some((k) => k.n === l || (h && (k.h === h || k.n === h.split(".")[0])) || (ip && k.ip === ip));
    };
    let n = 0;
    for (const it of items) {
      const data = { ...it.data };
      if (!data.signal && !isKnown(it)) data.signal = it.kind === "logiciel" ? "shadow-it" : it.kind === "vm" ? "orpheline" : "inconnu";
      const r = await q(
        `INSERT INTO discovery_item (id, source_id, kind, label, data) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (source_id, label) DO UPDATE SET data=EXCLUDED.data, last_seen=now() RETURNING (xmax = 0) AS inserted`,
        ["dsc-" + crypto.randomBytes(6).toString("hex"), sourceId, it.kind, String(it.label).slice(0, 300), data]
      );
      if (r.rows[0].inserted) n++;
    }
    await q("UPDATE discovery_source SET last_run=now(), last_error=NULL WHERE id=$1", [sourceId]);
    return n;
  } catch (e) {
    await q("UPDATE discovery_source SET last_run=now(), last_error=$2 WHERE id=$1", [sourceId, e.message.slice(0, 300)]);
    throw e;
  }
}

/** Planification : chaque source activée est collectée toutes les N heures. */
export function scheduleConnectors() {
  const run = async () => {
    const srcs = (await q("SELECT id FROM discovery_source WHERE enabled")).rows;
    for (const s of srcs) if (CONNECTORS[s.id]) await runConnector(s.id).then((n) => console.log(`[découverte] ${s.id} : ${n} nouveau(x)`)).catch((e) => console.warn(`[découverte] ${s.id} : ${e.message}`));
  };
  setInterval(run, C.intervalHours * 3600 * 1000).unref();
}

/** Active les sources dont la configuration est présente. */
export async function syncSourceFlags() {
  const on = { "src-vcenter": !!C.vcenter.url, "src-edr": !!C.graph.clientId, "src-ndr": !!C.darktrace.url, "src-etl": !!C.n8n.url, "src-ad": C.adComputers && config.ldap.enabled };
  for (const [id, enabled] of Object.entries(on)) await q("UPDATE discovery_source SET enabled=$2 WHERE id=$1 AND NOT (id='src-csv')", [id, enabled]);
}
