import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { DEVICE_STATUS } from "../model/schema";
import { catalogOf, deviceKinds, nextInventory, proposeName } from "../model/catalog";
import { Btn, Icon } from "../ui/kit";

// =====================================================================
// Parc en tableau (saisie en masse) : une ligne par matériel, comme dans
// Excel. On corrige sur place, on colle un bloc copié depuis Excel (les
// colonnes dans l'ordre du tableau), puis on enregistre en une fois.
// =====================================================================

type Row = { id?: string; kind?: string; status?: string; site?: string; serial?: string; model?: string; inventoryNumber?: string; assignedTo?: string; quantity?: number };
const COLS: { k: keyof Row; label: string; w?: number }[] = [
  { k: "kind", label: "Type", w: 170 },
  { k: "status", label: "État", w: 120 },
  { k: "site", label: "Site", w: 160 },
  { k: "serial", label: "N° de série" },
  { k: "model", label: "Modèle" },
  { k: "inventoryNumber", label: "N° d'inventaire" },
  { k: "assignedTo", label: "Attribué à" },
  { k: "quantity", label: "Qté", w: 60 },
];
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[«»"']/g, "").replace(/\s+/g, " ").trim();
const blank = (): Row => ({ status: "En stock" });
const fromEntity = (d: Entity): Row => ({ id: d.id, kind: d.f.kind, status: d.f.status, site: d.f.site, serial: d.f.serial, model: d.f.model, inventoryNumber: d.f.inventoryNumber, assignedTo: d.f.assignedTo, quantity: d.f.quantity });

export default function FleetGrid({ devices }: { devices: Entity[] }) {
  const db = useStore((s) => s.db);
  const upsert = useStore((s) => s.upsertEntity);
  const createMany = useStore((s) => s.createMany);
  const notify = useStore((s) => s.notify);
  const kinds = deviceKinds();
  const sites = byType(db, "site");
  const [edits, setEdits] = useState<Record<string, Row>>({});
  const [added, setAdded] = useState<Row[]>(() => Array.from({ length: 5 }, blank));

  const existing = useMemo(() => devices.map((d) => ({ ...fromEntity(d), ...(edits[d.id] || {}) })), [devices, edits]);
  const rows: Row[] = [...existing, ...added];
  const dirty = Object.keys(edits).filter((id) => {
    const d = db.entities[id];
    return d && COLS.some((c) => (edits[id][c.k] ?? "") !== (fromEntity(d)[c.k] ?? ""));
  });
  const filled = added.filter((r) => COLS.some((c) => c.k !== "status" && r[c.k] !== undefined && r[c.k] !== ""));
  const bad = filled.filter((r) => !r.kind);

  // Valeurs collées : type et site reconnus d'après leur libellé
  const kindOf = (v: string) => kinds.find((k) => norm(k) === norm(v)) || kinds.find((k) => norm(k).startsWith(norm(v)) || norm(v).startsWith(norm(k)));
  const siteOf = (v: string) => sites.find((s) => norm(s.name) === norm(v))?.id || sites.find((s) => norm(s.name).includes(norm(v)))?.id;
  const statusOf = (v: string) => DEVICE_STATUS.find((s) => norm(s) === norm(v) || norm(s).startsWith(norm(v)));
  const parse = (k: keyof Row, v: string): any => {
    v = v.trim();
    if (!v) return undefined;
    if (k === "kind") return kindOf(v);
    if (k === "site") return siteOf(v);
    if (k === "status") return statusOf(v) || "En stock";
    if (k === "quantity") return Number(v) > 0 ? Number(v) : undefined;
    return v;
  };

  const setCell = (i: number, k: keyof Row, v: any) => {
    if (i < existing.length) {
      const id = existing[i].id!;
      setEdits((p) => ({ ...p, [id]: { ...(p[id] || fromEntity(db.entities[id])), [k]: v } }));
    } else {
      const j = i - existing.length;
      setAdded((p) => p.map((r, x) => (x === j ? { ...r, [k]: v } : r)));
    }
  };

  /** Coller un bloc depuis Excel : lignes séparées par des retours, colonnes par des tabulations */
  const onPaste = (i: number, col: number) => (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return; // une seule valeur : collage normal
    e.preventDefault();
    const lines = text.replace(/\r/g, "").split("\n").filter((l, x, a) => l.length || x < a.length - 1);
    const grid = lines.map((l) => l.split("\t"));
    const unknown = new Set<string>();
    const nextAdded = [...added];
    const nextEdits: Record<string, Row> = {};
    grid.forEach((cells, r) => {
      const ri = i + r;
      cells.forEach((raw, c) => {
        const col2 = COLS[col + c];
        if (!col2) return;
        const v = parse(col2.k, raw);
        if (raw.trim() && v === undefined && (col2.k === "kind" || col2.k === "site")) unknown.add(raw.trim());
        if (ri < existing.length) {
          const id = existing[ri].id!;
          nextEdits[id] = { ...(edits[id] || fromEntity(db.entities[id])), ...(nextEdits[id] || {}), [col2.k]: v };
        } else {
          const j = ri - existing.length;
          while (nextAdded.length <= j) nextAdded.push(blank());
          nextAdded[j] = { ...nextAdded[j], [col2.k]: v };
        }
      });
    });
    if (Object.keys(nextEdits).length) setEdits((p) => ({ ...p, ...nextEdits }));
    setAdded([...nextAdded, ...Array.from({ length: 3 }, blank)]);
    notify(`${grid.length} ligne(s) collée(s)${unknown.size ? ` · non reconnu : ${[...unknown].slice(0, 3).join(", ")}` : ""}`, unknown.size ? "warn" : undefined);
  };

  const save = () => {
    if (bad.length) return notify(`${bad.length} nouvelle(s) ligne(s) sans type : choisissez-le ou videz la ligne`, "err");
    const cat = catalogOf(db);
    for (const id of dirty) {
      const d = db.entities[id];
      const r = edits[id];
      const f = { ...d.f };
      for (const c of COLS) if (c.k !== "id") f[c.k] = r[c.k] === "" ? undefined : r[c.k];
      if (f.status !== "Attribué") delete f.assignedTo;
      upsert({ ...d, f });
    }
    const taken = new Set<string>();
    const inputs = filled.map((r) => {
      const lot = Number(r.quantity) > 1;
      const inv = r.inventoryNumber || (!lot && cat.inventoryPrefix ? nextInventory(db, cat.inventoryPrefix, taken) : undefined);
      if (inv) taken.add(inv);
      const f: Record<string, any> = { kind: r.kind, status: r.status || "En stock", site: r.site, serial: r.serial, model: r.model, inventoryNumber: inv, assignedTo: r.status === "Attribué" ? r.assignedTo : undefined, quantity: lot ? Number(r.quantity) : undefined };
      for (const k of Object.keys(f)) if (f[k] === undefined || f[k] === "") delete f[k];
      return { type: "device" as const, name: proposeName({ kind: r.kind!, serial: r.serial, model: r.model, site: r.site ? db.entities[r.site]?.name : undefined, quantity: lot ? Number(r.quantity) : undefined }), f };
    });
    if (inputs.length) createMany(inputs, `${inputs.length} matériel(s) ajoutés en tableau`);
    notify(`${dirty.length} modification(s) et ${inputs.length} ajout(s) enregistrés`);
    setEdits({});
    setAdded(Array.from({ length: 5 }, blank));
  };

  const cell = (r: Row, i: number, c: (typeof COLS)[number], ci: number) => {
    const common = { onPaste: onPaste(i, ci) };
    if (c.k === "kind")
      return (
        <select value={r.kind || ""} onChange={(e) => setCell(i, "kind", e.target.value || undefined)} {...common}>
          <option value="">—</option>
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      );
    if (c.k === "status")
      return (
        <select value={r.status || ""} onChange={(e) => setCell(i, "status", e.target.value)} {...common}>
          {DEVICE_STATUS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      );
    if (c.k === "site")
      return (
        <select value={r.site || ""} onChange={(e) => setCell(i, "site", e.target.value || undefined)} {...common}>
          <option value="">—</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      );
    if (c.k === "quantity") return <input type="number" min={1} value={r.quantity ?? ""} onChange={(e) => setCell(i, "quantity", e.target.value === "" ? undefined : Number(e.target.value))} {...common} />;
    return <input value={(r[c.k] as string) ?? ""} disabled={c.k === "assignedTo" && r.status !== "Attribué"} onChange={(e) => setCell(i, c.k, e.target.value || undefined)} {...common} />;
  };

  return (
    <div className="card stack">
      <div className="paste-zone">
        <Icon name="ClipboardPaste" size={16} />
        <span className="grow">
          Copiez des lignes dans Excel (colonnes dans cet ordre : type, état, site, n° de série, modèle, n° d'inventaire, attribué à, quantité), cliquez dans la première case à remplir, puis <b>Ctrl + V</b>. Les lignes vertes seront créées, les jaunes modifiées.
        </span>
      </div>
      <div className="grid-edit" style={{ maxHeight: "60vh" }}>
        <table>
          <thead>
            <tr>
              <th />
              {COLS.map((c) => (
                <th key={c.k} style={c.w ? { width: c.w } : undefined}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const isNew = i >= existing.length;
              const cls = isNew ? (filled.includes(r) ? (r.kind ? "new" : "bad") : "") : dirty.includes(r.id!) ? "dirty" : "";
              return (
                <tr key={r.id || `n${i}`} className={cls}>
                  <td className="rn">{isNew ? "+" : i + 1}</td>
                  {COLS.map((c, ci) => (
                    <td key={c.k}>{cell(r, i, c, ci)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row gap-s">
        <Btn small kind="ghost" icon="Plus" onClick={() => setAdded((p) => [...p, ...Array.from({ length: 10 }, blank)])}>
          10 lignes de plus
        </Btn>
        <span className="grow" />
        <span className="muted small">
          {dirty.length} modification(s) · {filled.length} nouvelle(s) ligne(s){bad.length ? ` · ${bad.length} sans type` : ""}
        </span>
        <Btn
          small
          kind="ghost"
          disabled={!dirty.length && !filled.length}
          onClick={() => {
            setEdits({});
            setAdded(Array.from({ length: 5 }, blank));
          }}
        >
          Tout annuler
        </Btn>
        <Btn small kind="primary" icon="Check" disabled={!dirty.length && !filled.length} onClick={save}>
          Enregistrer
        </Btn>
      </div>
    </div>
  );
}
