import React, { useEffect, useState } from "react";
import { useStore } from "../model/store";
import { Badge, Card, EntityLink, Icon, fmtDate } from "../ui/kit";
import { DEMO, api } from "../api";

const COLORS: Record<string, string> = { création: "#018752", modification: "#0e7490", suppression: "#EF3125", validation: "#7c3aed", import: "#475569", découverte: "#d97706", conformité: "#1d4ed8", connexion: "#64748b", "échec de connexion": "#EF3125", "connexion refusée": "#b45309", déconnexion: "#94a3b8", export: "#0f766e", droits: "#9333ea" };

interface Row {
  id: string;
  at: string;
  by: string;
  action: string;
  target: string;
  targetId?: string;
  detail?: string;
  ip?: string;
}

export default function Journal() {
  const db = useStore((s) => s.db);
  const me = useStore((s) => s.me);
  const isAdmin = !DEMO && (me?.role === "admin" || me?.role === "superadmin");
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [server, setServer] = useState<Row[] | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    const t = setTimeout(() => {
      const p = new URLSearchParams({ limit: "1000", ...(q ? { q } : {}), ...(action ? { action } : {}) });
      api.get(`/api/admin/audit?${p}`).then((rows: any[]) =>
        setServer(rows.map((r) => ({ id: String(r.id), at: r.at, by: r.username || "Système", action: r.action, target: r.target_label || r.target_id || "", targetId: r.target_id, detail: r.detail?.text || (r.detail ? JSON.stringify(r.detail) : ""), ip: r.ip })))
      );
    }, 250);
    return () => clearTimeout(t);
  }, [isAdmin, q, action]);

  const local: Row[] = db.audit.filter((a) => (!action || a.action === action) && (!q || `${a.target} ${a.detail} ${a.by}`.toLowerCase().includes(q.toLowerCase())));
  const rows = isAdmin ? server || [] : local;

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Journal d'audit</h1>
          <p className="muted">Qui a fait quoi, quand et depuis où. Le journal est en ajout seul : la base refuse toute modification ou suppression (ISO 27001, journalisation).</p>
        </div>
        {isAdmin && (
          <a className="btn" href={`/api/admin/audit?format=csv&limit=5000${action ? `&action=${encodeURIComponent(action)}` : ""}`}>
            <Icon name="Download" /> Exporter (CSV)
          </a>
        )}
      </div>
      {!isAdmin && !DEMO && <div className="callout"><Icon name="Info" /> Vous voyez les modifications du référentiel. Les connexions et l'export complet sont réservés aux administrateurs.</div>}
      <div className="toolbar">
        <div className="input-icon">
          <Icon name="Search" size={15} />
          <input placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">Toutes les actions</option>
          {Object.keys(COLORS).map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <span className="grow" />
        <span className="muted small">{rows.length} entrée(s)</span>
      </div>
      <Card pad={false}>
        <table className="tbl">
          <thead>
            <tr>
              <th style={{ width: 150 }}>Date</th>
              <th style={{ width: 190 }}>Auteur</th>
              <th style={{ width: 140 }}>Action</th>
              <th>Objet</th>
              <th>Détail</th>
              {isAdmin && <th style={{ width: 110 }}>IP</th>}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 500).map((a) => (
              <tr key={a.id}>
                <td className="small">{fmtDate(a.at, true)}</td>
                <td className="small">{a.by}</td>
                <td>
                  <Badge color={COLORS[a.action] || "#475569"}>{a.action}</Badge>
                </td>
                <td>{a.targetId && db.entities[a.targetId] ? <EntityLink e={db.entities[a.targetId]} /> : <span>{a.target}</span>}</td>
                <td className="small muted">{a.detail}</td>
                {isAdmin && <td className="small mono muted">{a.ip}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
