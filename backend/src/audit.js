import { q } from "./db.js";

/**
 * Trace une action (ISO 27001 A.8.15). Ne lève jamais : un échec d'écriture
 * du journal est consigné dans les logs du conteneur.
 */
export async function audit(req, action, targetType, targetId, detail, targetLabel, client) {
  const u = req?.session?.user;
  const params = [
    u?.id ?? null,
    u?.username ?? detail?.username ?? null,
    action,
    targetType ?? null,
    targetId == null ? null : String(targetId),
    targetLabel ?? null,
    detail ? JSON.stringify(detail) : null,
    req?.ip ?? null,
    req?.get?.("user-agent")?.slice(0, 300) ?? null,
  ];
  try {
    await (client || { query: q }).query(
      `INSERT INTO audit_log (user_id, username, action, target_type, target_id, target_label, detail, ip, user_agent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      params
    );
  } catch (e) {
    console.error("[audit] écriture impossible :", e.message, action, targetId);
    if (client) throw e;
  }
}
