import React, { useEffect, useMemo, useRef, useState } from "react";
import { ICONS } from "./icons";
import type { Entity, EntityType, FieldDef, Alternative } from "../model/types";
import { ALT_STATUSES } from "../model/types";
import { CRIT_COLOR, TYPES } from "../model/schema";
import { useStore } from "../model/store";

export function Icon({ name, size = 16, ...rest }: { name: string; size?: number; className?: string; style?: React.CSSProperties }) {
  const C = ICONS[name] || ICONS.Circle;
  return <C size={size} strokeWidth={1.8} {...rest} />;
}

export function Btn({ kind = "default", icon, children, small, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "default" | "primary" | "ghost" | "danger"; icon?: string; small?: boolean }) {
  return (
    <button {...rest} className={`btn btn-${kind}${small ? " btn-sm" : ""} ${rest.className || ""}`}>
      {icon && <Icon name={icon} size={small ? 14 : 16} />}
      {children}
    </button>
  );
}

export function Badge({ children, color = "#475569", bg, title }: { children: React.ReactNode; color?: string; bg?: string; title?: string }) {
  return (
    <span className="badge" title={title} style={{ color, background: bg || `${color}14`, borderColor: `${color}33` }}>
      {children}
    </span>
  );
}

export function Crit({ v }: { v?: string }) {
  if (!v) return <span className="muted">—</span>;
  return <Badge color={CRIT_COLOR[v] || "#475569"}>{v}</Badge>;
}

export function TypeChip({ type, label }: { type: EntityType; label?: string }) {
  const m = TYPES[type];
  return (
    <span className="typechip" style={{ color: m.color, background: m.bg }}>
      <Icon name={m.icon} size={12} />
      {label ?? m.label}
    </span>
  );
}

export function EntityLink({ e, onOpen }: { e?: Entity; onOpen?: (id: string) => void }) {
  if (!e) return <span className="muted">—</span>;
  const m = TYPES[e.type];
  return (
    <button className="elink" onClick={(ev) => (ev.stopPropagation(), onOpen ? onOpen(e.id) : openEntity(e.id))} title={m.label}>
      <span className="dot" style={{ background: m.color }} />
      {e.name}
    </button>
  );
}

// Bus d'ouverture de fiche (évite de propager des callbacks partout)
type Opener = (id: string) => void;
let opener: Opener = () => {};
export const setOpener = (fn: Opener) => (opener = fn);
export const openEntity = (id: string) => opener(id);

export function Card({ title, actions, children, className, pad = true }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card ${className || ""}`}>
      {(title || actions) && (
        <header className="card-h">
          <h3>{title}</h3>
          <div className="row gap-s">{actions}</div>
        </header>
      )}
      <div className={pad ? "card-b" : ""}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone, icon, onClick }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string; icon?: string; onClick?: () => void }) {
  return (
    <div className={`stat ${onClick ? "clickable" : ""}`} onClick={onClick}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon && <Icon name={icon} size={16} style={{ color: tone || "#94a3b8" }} />}
      </div>
      <div className="stat-v" style={{ color: tone }}>
        {value}
      </div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function Bar({ value, color = "#EF3125", height = 6 }: { value: number; color?: string; height?: number }) {
  return (
    <div className="bar" style={{ height }}>
      <div style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: React.ReactNode; count?: number }[] }) {
  return (
    <div className="tabs">
      {items.map((it) => (
        <button key={it.id} className={value === it.id ? "on" : ""} onClick={() => onChange(it.id)}>
          {it.label}
          {it.count !== undefined && <span className="cnt">{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`}>
        <header>
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">
            <Icon name="X" />
          </button>
        </header>
        <div className="modal-b">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export function Empty({ icon = "Inbox", title, children }: { icon?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={28} />
      <strong>{title}</strong>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}

export function Toast() {
  const toast = useStore((s) => s.toast);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setShow(true);
    const t = setTimeout(() => setShow(false), 2800);
    return () => clearTimeout(t);
  }, [toast?.at]);
  if (!toast || !show) return null;
  return (
    <div className={`toast toast-${toast.kind}`}>
      <Icon name={toast.kind === "err" ? "CircleAlert" : toast.kind === "warn" ? "TriangleAlert" : "CircleCheck"} />
      {toast.msg}
    </div>
  );
}

/** Sélecteur d'objet du référentiel avec recherche. */
export function EntityPicker({ value, onChange, types, multiple, placeholder = "Rechercher…", exclude, kinds }: { value: any; onChange: (v: any) => void; types?: EntityType[]; multiple?: boolean; placeholder?: string; exclude?: string[]; kinds?: string[] }) {
  const db = useStore((s) => s.db);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const sel: string[] = multiple ? value || [] : value ? [value] : [];
  const opts = useMemo(() => {
    const nq = q.toLowerCase();
    const list = Object.values(db.entities).filter(
      (e) => !(e.type === "actor" && e.f.archived && !sel.includes(e.id)) && (!types || types.includes(e.type)) && (!kinds || kinds.includes(e.f.kind)) && !(exclude || []).includes(e.id) && (!nq || e.name.toLowerCase().includes(nq) || String(e.f.otherNames || "").toLowerCase().includes(nq) || (e.code || "").toLowerCase().includes(nq) || (e.f.parent && db.entities[e.f.parent]?.name.toLowerCase().includes(nq)))
    );
    // Organigramme (point 41) : chaque direction suivie de ses départements
    if (kinds?.includes("Direction")) {
      const dirs = list.filter((e) => e.f.kind === "Direction").sort((a, b) => a.name.localeCompare(b.name, "fr"));
      const out: Entity[] = [];
      const placed = new Set<string>();
      const parentsWithHits = new Set(list.filter((e) => e.f.parent).map((e) => e.f.parent));
      for (const d of [...dirs, ...[...parentsWithHits].map((p) => db.entities[p]).filter((p) => p && !dirs.includes(p) && p.f.kind === "Direction")]) {
        if (placed.has(d.id)) continue;
        out.push(d);
        placed.add(d.id);
        for (const k of list.filter((e) => e.f.parent === d.id).sort((a, b) => a.name.localeCompare(b.name, "fr"))) (out.push(k), placed.add(k.id));
      }
      return [...out, ...list.filter((e) => !placed.has(e.id))].slice(0, 120);
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, "fr")).slice(0, 60);
  }, [db.entities, q, types, exclude, kinds, value]);
  const pick = (id: string) => {
    if (multiple) onChange(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
    else (onChange(id), setOpen(false));
    setQ("");
  };
  return (
    <div className="picker" ref={ref}>
      <div className="picker-box" onClick={() => setOpen(true)}>
        {sel.map((id) => {
          const e = db.entities[id];
          if (!e) return null;
          return (
            <span key={id} className="pill" style={{ borderColor: TYPES[e.type].color + "55" }}>
              <span className="dot" style={{ background: TYPES[e.type].color }} />
              {e.name}
              <button onClick={(ev) => (ev.stopPropagation(), multiple ? onChange(sel.filter((x) => x !== id)) : onChange(undefined))}>×</button>
            </span>
          );
        })}
        {(multiple || !sel.length) && <input value={q} placeholder={sel.length ? "" : placeholder} onChange={(e) => (setQ(e.target.value), setOpen(true))} onFocus={() => setOpen(true)} />}
      </div>
      {open && (
        <div className="picker-menu">
          {opts.length === 0 && <div className="muted pad-s">Aucun résultat</div>}
          {opts.map((e) => (
            <button key={e.id} className={sel.includes(e.id) ? "on" : ""} onClick={() => pick(e.id)} style={e.type === "actor" && e.f.parent && kinds?.includes("Direction") ? { paddingLeft: 28 } : undefined}>
              <span className="dot" style={{ background: TYPES[e.type].color }} />
              <span className="grow">{e.type === "actor" && e.f.kind === "Direction" && kinds?.includes("Direction") ? <b>{e.name}</b> : e.name}</span>
              <span className="muted small">{e.type === "actor" && e.f.kind ? e.f.kind : TYPES[e.type].label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function FieldInput({ def, value, onChange }: { def: FieldDef; value: any; onChange: (v: any) => void }) {
  switch (def.type) {
    case "textarea":
      return <textarea rows={3} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
    case "number":
      return <input type="number" value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />;
    case "date":
      return <input type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} />;
    case "bool":
      return (
        <label className="switch">
          <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
          <span />
          {value ? "Oui" : "Non"}
        </label>
      );
    case "select":
      return (
        <select value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">—</option>
          {def.options?.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
    case "multiselect":
      return (
        <div className="row wrap gap-s">
          {def.options?.map((o) => {
            const on = (value || []).includes(o);
            return (
              <button key={o} type="button" className={`chip ${on ? "on" : ""}`} onClick={() => onChange(on ? value.filter((x: string) => x !== o) : [...(value || []), o])}>
                {o}
              </button>
            );
          })}
        </div>
      );
    case "ref":
      return <EntityPicker value={value} onChange={onChange} types={def.refTypes} kinds={def.kinds} />;
    case "refs":
      return <EntityPicker value={value} onChange={onChange} types={def.refTypes} kinds={def.kinds} multiple />;
    case "money":
      return (
        <div className="money">
          <input type="number" min={0} step={100} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />
          <span>€ HT</span>
        </div>
      );
    case "alternatives":
      return <AlternativesInput value={value || []} onChange={onChange} />;
    case "handlers":
      return <HandlersInput value={value} onChange={onChange} />;
    case "applist":
      return <AppListInput value={value} onChange={onChange} />;
    default:
      return <input type={def.type === "url" ? "url" : "text"} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} />;
  }
}

export function fmtValue(def: FieldDef, v: any, db: any): React.ReactNode {
  if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return <span className="muted">—</span>;
  if (def.key === "criticality") return <Crit v={v} />;
  if (def.type === "bool") return v ? <Badge color="#018752">Oui</Badge> : <Badge color="#94a3b8">Non</Badge>;
  if (def.type === "ref") return <EntityLink e={db.entities[v]} />;
  if (def.type === "refs")
    return (
      <div className="row wrap gap-s">
        {v.map((id: string) => (
          <EntityLink key={id} e={db.entities[id]} />
        ))}
      </div>
    );
  if (def.type === "multiselect") return v.join(", ");
  if (def.type === "url")
    return (
      <a href={v} target="_blank" rel="noreferrer">
        {v}
      </a>
    );
  if (def.type === "date") return new Date(v).toLocaleDateString("fr-FR");
  if (def.type === "money") return Number(v).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  if (def.type === "alternatives") return <AlternativesView value={v} />;
  if (def.type === "applist")
    return (
      <table className="tbl compact handlers-view">
        <tbody>
          {(v as any[]).map((a, i) => (
            <tr key={i}>
              <td>{a.name}</td>
              <td>{a.critical ? <Badge color="#EF3125">Critique</Badge> : <span className="muted small">non critique</span>}</td>
              <td className="muted small">{a.users || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  if (def.type === "handlers")
    return (
      <table className="tbl compact handlers-view">
        <tbody>
          {(v as any[]).map((h, i) => (
            <tr key={i}>
              <td>{h.task}</td>
              <td>{h.person || <span className="muted">à préciser</span>}</td>
              <td className="muted small">{h.email ? <a href={`mailto:${h.email}`}>{h.email}</a> : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  return String(v);
}

const ALT_FIELDS: { k: keyof Alternative; label: string; type: "text" | "number" | "select" | "textarea"; options?: string[] }[] = [
  { k: "name", label: "Solution", type: "text" },
  { k: "vendor", label: "Éditeur", type: "text" },
  { k: "hosting", label: "Hébergement", type: "select", options: ["On-premise", "SaaS", "Cloud IaaS", "Hybride"] },
  { k: "annualCost", label: "Coût annuel estimé (€)", type: "number" },
  { k: "oneOffCost", label: "Coût de mise en place (€)", type: "number" },
  { k: "transitionWeeks", label: "Durée de transition (semaines)", type: "number" },
  { k: "difficulty", label: "Difficulté (1 simple – 5 très difficile)", type: "select", options: ["1", "2", "3", "4", "5"] },
  { k: "status", label: "Statut", type: "select", options: [...ALT_STATUSES] },
  { k: "dataMigration", label: "Reprise des données", type: "textarea" },
  { k: "pros", label: "Avantages", type: "textarea" },
  { k: "cons", label: "Inconvénients", type: "textarea" },
];

function AlternativesInput({ value, onChange }: { value: Alternative[]; onChange: (v: Alternative[]) => void }) {
  const set = (i: number, k: keyof Alternative, v: any) => onChange(value.map((a, j) => (j === i ? { ...a, [k]: v } : a)));
  // Coûts des solutions de rechange : réservés à la DSI
  const declarant = useStore((s) => s.role)() === "declarant";
  const fields = declarant ? ALT_FIELDS.filter((f) => f.k !== "annualCost" && f.k !== "oneOffCost") : ALT_FIELDS;
  return (
    <div className="alts">
      {value.map((a, i) => (
        <div key={i} className="alt-card">
          <div className="alt-grid">
            {fields.map((f) => (
              <label key={f.k} className={f.type === "textarea" ? "wide" : ""}>
                <span>{f.label}</span>
                {f.type === "select" ? (
                  <select value={(a[f.k] as any) ?? ""} onChange={(e) => set(i, f.k, e.target.value === "" ? undefined : f.k === "difficulty" ? Number(e.target.value) : e.target.value)}>
                    <option value="">—</option>
                    {f.options!.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea rows={2} value={(a[f.k] as any) ?? ""} onChange={(e) => set(i, f.k, e.target.value || undefined)} />
                ) : (
                  <input type={f.type} value={(a[f.k] as any) ?? ""} onChange={(e) => set(i, f.k, e.target.value === "" ? undefined : f.type === "number" ? Number(e.target.value) : e.target.value)} />
                )}
              </label>
            ))}
          </div>
          <button type="button" className="link danger" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            Retirer cette solution de rechange
          </button>
        </div>
      ))}
      <button type="button" className="btn ghost sm" onClick={() => onChange([...value, { name: "", status: "Analysée" }])}>
        + Ajouter une solution de rechange
      </button>
    </div>
  );
}

const ALT_COLOR: Record<string, string> = { Analysée: "#64748b", Envisagée: "#0e7490", "À prioriser": "#d97706", "En cours de déploiement": "#7c3aed", Déployée: "#018752" };

/** Solutions de rechange en lecture : une carte par solution, textes repliés à la ligne (rien ne dépasse). */
function AlternativesView({ value }: { value: Alternative[] }) {
  const figs = (a: Alternative) =>
    [
      a.annualCost !== undefined && `${a.annualCost.toLocaleString("fr-FR")} € / an`,
      a.oneOffCost !== undefined && `mise en place ${a.oneOffCost.toLocaleString("fr-FR")} €`,
      a.transitionWeeks !== undefined && `${a.transitionWeeks} sem. de transition`,
      a.difficulty && `difficulté ${a.difficulty}/5`,
      a.hosting,
    ].filter(Boolean) as string[];
  return (
    <div className="alt-view">
      {value.map((a, i) => (
        <div key={i} className="alt-v">
          <div className="row gap-s wrap">
            <b>{a.name || "—"}</b>
            {a.vendor && <span className="muted small">{a.vendor}</span>}
            <span className="grow" />
            {a.status && <Badge color={ALT_COLOR[a.status] || "#64748b"}>{a.status}</Badge>}
          </div>
          {figs(a).length > 0 && <div className="small muted">{figs(a).join(" · ")}</div>}
          {a.dataMigration && <div className="small"><span className="muted">Reprise des données : </span>{a.dataMigration}</div>}
          {a.pros && <div className="small"><span style={{ color: "#018752" }}>+ </span>{a.pros}</div>}
          {a.cons && <div className="small"><span style={{ color: "#EF3125" }}>− </span>{a.cons}</div>}
        </div>
      ))}
    </div>
  );
}

export const fmtDate = (s?: string, time = false) => (s ? new Date(s).toLocaleString("fr-FR", time ? { dateStyle: "short", timeStyle: "short" } : { dateStyle: "medium" }) : "—");


/** Aide d'un champ : petit « ? » qui ouvre une bulle d'explication (clic, ou survol). */
export function Hint({ text }: { text?: string }) {
  const [open, setOpen] = React.useState(false);
  if (!text) return null;
  return (
    <span className="hint" onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        className="hint-btn"
        aria-label="Aide sur ce champ"
        aria-expanded={open}
        onClick={(ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          setOpen(!open);
        }}
        onBlur={() => setOpen(false)}
      >
        ?
      </button>
      {open && (
        <span className="hint-pop" role="tooltip">
          {text}
        </span>
      )}
    </span>
  );
}

/** Profil de poste : « tâche → personne qui s'en occupe → e-mail » */
export const STANDARD_TASKS = ["Préparer le matériel", "Fournir le téléphone", "Ouvrir les comptes et accès"];
/** Applications portées par une plateforme (ex. WinDev) : liste légère, une ligne par application */
function AppListInput({ value, onChange }: { value?: { name: string; critical?: boolean; users?: string }[]; onChange: (v: any) => void }) {
  const rows = value && value.length ? value : [{ name: "" }];
  const upd = (i: number, k: string, v: any) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)).filter((r, j) => r.name || j === i));
  return (
    <div className="handlers">
      <table className="tbl compact">
        <thead>
          <tr>
            <th>Application</th>
            <th>Critique</th>
            <th>Utilisateurs</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                <input value={r.name} placeholder="ex. DynPark" onChange={(e) => upd(i, "name", e.target.value)} />
              </td>
              <td>
                <label className="switch">
                  <input type="checkbox" checked={!!r.critical} onChange={(e) => upd(i, "critical", e.target.checked)} />
                  <span />
                  {r.critical ? "Oui" : "Non"}
                </label>
              </td>
              <td>
                <input value={r.users || ""} placeholder="ex. Agences, Logistique" onChange={(e) => upd(i, "users", e.target.value)} />
              </td>
              <td>
                <button type="button" className="icon-btn sm" title="Retirer la ligne" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                  <Icon name="X" size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Btn small kind="ghost" icon="Plus" type="button" onClick={() => onChange([...rows.filter((r) => r.name), { name: "" }])}>
        Ajouter une application
      </Btn>
    </div>
  );
}

function HandlersInput({ value, onChange }: { value?: { task: string; person?: string; email?: string }[]; onChange: (v: any) => void }) {
  const rows: { task: string; person?: string; email?: string }[] = value && value.length ? value : STANDARD_TASKS.map((task) => ({ task }));
  const upd = (i: number, k: string, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="handlers">
      <table className="tbl compact">
        <thead>
          <tr>
            <th>Tâche</th>
            <th>Personne qui s'en occupe</th>
            <th>E-mail pour la demande</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                <input list="handler-tasks" value={r.task} onChange={(e) => upd(i, "task", e.target.value)} />
              </td>
              <td>
                <input value={r.person || ""} placeholder="ex. Céline" onChange={(e) => upd(i, "person", e.target.value)} />
              </td>
              <td>
                <input type="email" value={r.email || ""} placeholder="prenom.nom@dyneff.fr" onChange={(e) => upd(i, "email", e.target.value)} />
              </td>
              <td>
                <button type="button" className="icon-btn sm" title="Retirer la ligne" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                  <Icon name="X" size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <datalist id="handler-tasks">
        {[...STANDARD_TASKS, "Carte carburant", "Badge d'accès", "Véhicule de service"].map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <Btn small kind="ghost" icon="Plus" type="button" onClick={() => onChange([...rows, { task: "" }])}>
        Ajouter une tâche
      </Btn>
      <span className="muted small"> Une tâche du même nom qu'un matériel ou un accès du profil (ex. « Carte carburant ») part vers cette personne ; sinon le matériel va à « Préparer le matériel » et les accès à « Ouvrir les comptes et accès ».</span>
    </div>
  );
}
