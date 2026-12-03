import React, { useMemo, useState } from "react";
import { useStore } from "../model/store";
import type { Entity, FieldDef } from "../model/types";
import { DEVICE_STATUS, fieldVisible, fieldsFor } from "../model/schema";
import { catalogOf, nextInventory, proposeName, type DeviceType } from "../model/catalog";
import { Btn, EntityPicker, FieldInput, Hint, Icon, Modal } from "./kit";
import { printLabels } from "./labels";

// =====================================================================
// Nouveau matériel, formulaire guidé :
// 1. le type, en vignettes (les plus courants) ou dans le catalogue complet ;
// 2. l'essentiel (état, site, n° de série) et les questions propres au type ;
// 3. les détails d'achat et de garantie, repliés.
// Trois façons d'ajouter : un matériel, un lot, ou une liste de n° de série.
// Un serveur ou un équipement d'infrastructure devient une fiche « Composant
// d'infra » : un seul objet, visible aussi dans « Capacité des serveurs ».
// =====================================================================

type Mode = "one" | "lot" | "serials";

/** Vignette : les types qui ne diffèrent que par la précision entre « » (PC cyber Internet / réseau) n'en font qu'une */
const base = (n: string) => n.replace(/\s*« .+ »$/, "");
const variant = (n: string) => /« (.+) »$/.exec(n)?.[1];

/** Questions posées pour un composant d'infra, selon le jeu de questions du type */
const INFRA_KEYS: Record<string, { main: string[]; details: string[] }> = {
  serveur: { main: ["hostname", "ip", "adminIp", "os", "cpuCores", "ramGb", "storageGb", "gpuModel", "gpuMemGb", "location"], details: ["inventoryNumber", "model", "purchaseDate", "warrantyEnd", "warrantyContract", "cpuOvercommit"] },
  stockage: { main: ["hostname", "ip", "adminIp", "storageGb", "location"], details: ["inventoryNumber", "model", "purchaseDate", "warrantyEnd", "warrantyContract"] },
  reseau: { main: ["hostname", "ip", "os", "eos", "location"], details: ["inventoryNumber", "model", "purchaseDate", "warrantyEnd", "warrantyContract"] },
};
const INFRA_LABEL: Record<string, string> = { os: "Système / version du logiciel", eos: "Fin de support du constructeur" };

export function DeviceForm({ initial, onClose, onOpen }: { initial?: Record<string, any>; onClose: () => void; onOpen: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const canWrite = useStore((s) => s.canWrite);
  const upsert = useStore((s) => s.upsertEntity);
  const createMany = useStore((s) => s.createMany);
  const addRelation = useStore((s) => s.addRelation);
  const notify = useStore((s) => s.notify);
  const declarant = useStore((s) => s.role)() === "declarant";
  const cat = catalogOf(db);
  const usable = (t: DeviceType) => !t.archived && canWrite(t.target);
  const types = cat.types.filter(usable);

  const [mode, setMode] = useState<Mode>("one");
  const [kind, setKind] = useState<string>(initial?.kind && types.some((t) => t.name === initial.kind) ? initial.kind : "");
  const [more, setMore] = useState(!!initial?.kind && !types.find((t) => t.name === initial.kind)?.favorite);
  const [search, setSearch] = useState("");
  const [f, setF] = useState<Record<string, any>>({ status: "En stock", ...(initial || {}) });
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [serials, setSerials] = useState("");
  const [details, setDetails] = useState(false);
  const [saved, setSaved] = useState<Entity[] | null>(null);
  const [assignee, setAssignee] = useState("");

  const type = types.find((t) => t.name === kind);
  const infra = type?.target === "infra";
  const effMode: Mode = infra ? "one" : mode;
  const set = (k: string, v: any) => setF((p) => ({ ...p, [k]: v }));
  const siteName = (id?: string) => (id ? db.entities[id]?.name : undefined);

  // ---- Vignettes et catalogue
  const favorites = useMemo(() => {
    const out: { label: string; icon: string; members: DeviceType[] }[] = [];
    for (const t of types.filter((x) => x.favorite)) {
      const b = base(t.name);
      const g = out.find((x) => x.label === b);
      if (g) g.members.push(t);
      else out.push({ label: b, icon: t.icon, members: [t] });
    }
    return out;
  }, [types]);
  const n = search.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const matches = (t: DeviceType) => !n || `${t.name} ${t.family}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(n);
  const families = [...cat.families, ...new Set(types.map((t) => t.family).filter((x) => !cat.families.includes(x)))]
    .map((fam) => ({ fam, list: types.filter((t) => t.family === fam && (n ? matches(t) : !t.favorite)) }))
    .filter((x) => x.list.length);
  const tile = favorites.find((g) => g.members.some((m) => m.name === kind));
  const pick = (t: string) => {
    setKind(t);
    if (!nameTouched) setName("");
  };

  // ---- Champs
  const deviceDefs = useMemo(() => fieldsFor("device", db.customFields.device).filter((d) => !(declarant && d.dsiOnly)), [db.customFields.device, declarant]);
  const infraDefs = useMemo(() => fieldsFor("infra", db.customFields.infra), [db.customFields.infra]);
  const fv = { ...f, kind: infra ? type?.infraKind : kind };
  let questionGroups: [string, FieldDef[]][] = [];
  let detailDefs: FieldDef[] = [];
  if (type && !infra) {
    const qs = deviceDefs.filter((d) => d.qsets && fieldVisible(d, fv));
    questionGroups = [...new Set(qs.map((d) => d.group!))].map((g) => [g, qs.filter((d) => d.group === g)]);
    detailDefs = deviceDefs.filter((d) => d.details && fieldVisible(d, fv) && !(effMode === "lot" && d.key === "inventoryNumber"));
  } else if (type && infra) {
    const keys = INFRA_KEYS[type.questions] || INFRA_KEYS.reseau;
    const get = (k: string) => infraDefs.find((d) => d.key === k);
    const main = keys.main.map(get).filter((d): d is FieldDef => !!d && fieldVisible(d, fv)).map((d) => ({ ...d, label: INFRA_LABEL[d.key] || d.label }));
    questionGroups = [[`${type.name} · questions propres à ce type`, main]];
    detailDefs = keys.details.map(get).filter((d): d is FieldDef => !!d);
  }
  const customDevice = !infra ? deviceDefs.filter((d) => d.custom && fieldVisible(d, fv)) : [];

  // ---- Nom et inventaire proposés
  const serialList = useMemo(() => [...new Set(serials.split(/[\n;,\t]+/).map((x) => x.trim()).filter(Boolean))], [serials]);
  const autoName = type ? proposeName({ kind: type.name, serial: f.serial, site: siteName(f.site), model: f.model, quantity: effMode === "lot" ? Number(f.quantity) || 0 : undefined, hostname: infra ? f.hostname : undefined }) : "";
  const shownName = nameTouched ? name : autoName;
  const invProposal = cat.inventoryPrefix && effMode !== "lot" ? nextInventory(db, cat.inventoryPrefix) : "";
  const dupSerials = useMemo(() => {
    const known = new Set(Object.values(db.entities).filter((e) => e.f?.serial).map((e) => String(e.f.serial).toLowerCase()));
    return (effMode === "serials" ? serialList : f.serial ? [String(f.serial)] : []).filter((s) => known.has(s.toLowerCase()));
  }, [db.entities, effMode, serialList, f.serial]);

  const save = () => {
    if (!type) return notify("Choisissez le type de matériel", "err");
    if (effMode === "lot" && !(Number(f.quantity) > 1)) return notify("Indiquez combien il y en a dans le lot (2 ou plus)", "err");
    if (effMode === "serials" && !serialList.length) return notify("Collez au moins un numéro de série", "err");
    if (effMode !== "serials" && !shownName.trim()) return notify("Indiquez un nom", "err");
    const clean = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ""));
    if (infra) {
      const keys = [...(INFRA_KEYS[type.questions] || INFRA_KEYS.reseau).main, ...(INFRA_KEYS[type.questions] || INFRA_KEYS.reseau).details, "serial"];
      const body = clean({
        kind: type.infraKind,
        hardwareType: type.name,
        env: "Production",
        status: "Actif",
        ...Object.fromEntries(keys.map((k) => [k, f[k]])),
        inventoryNumber: f.inventoryNumber || invProposal || undefined,
      });
      const e = upsert({ type: "infra", name: shownName.trim(), f: body });
      if (f.site) addRelation("located_at", e.id, f.site);
      notify(`${type.name} enregistré : il apparaît aussi dans « Capacité des serveurs »`);
      return setSaved([e]);
    }
    const allowed = new Set(["status", "site", "serial", "assignedTo", "quantity", ...deviceDefs.filter((d) => fieldVisible(d, fv)).map((d) => d.key)]);
    const common = clean({ ...Object.fromEntries(Object.entries(f).filter(([k]) => allowed.has(k))), kind: type.name });
    if (common.status !== "Attribué") delete common.assignedTo;
    if (effMode === "lot") {
      delete common.serial;
      delete common.inventoryNumber;
      const e = upsert({ type: "device", name: shownName.trim(), f: { ...common, quantity: Number(f.quantity) } });
      notify(`Lot de ${f.quantity} enregistré`);
      return setSaved([e]);
    }
    delete common.quantity;
    if (effMode === "one") {
      const e = upsert({ type: "device", name: shownName.trim(), f: { ...common, inventoryNumber: f.inventoryNumber || invProposal || undefined } });
      notify("Matériel enregistré");
      return setSaved([e]);
    }
    // Plusieurs numéros de série : une fiche par numéro, inventaire numéroté à la suite
    const taken = new Set<string>();
    const inputs = serialList.map((serial) => {
      const inv = cat.inventoryPrefix ? nextInventory(db, cat.inventoryPrefix, taken) : undefined;
      if (inv) taken.add(inv);
      return { type: "device" as const, name: proposeName({ kind: type.name, serial, site: siteName(f.site), model: f.model }), f: clean({ ...common, serial, inventoryNumber: inv }) };
    });
    const out = createMany(inputs, `${inputs.length} ${type.name} ajoutés au parc`);
    notify(`${out.length} fiche(s) créée(s), une par numéro de série`);
    setSaved(out);
  };

  const again = () => {
    setSaved(null);
    setF((p) => ({ ...p, serial: undefined, inventoryNumber: undefined, hostname: undefined, ip: undefined, adminIp: undefined, assignedTo: undefined, imei: undefined, phoneNumber: undefined }));
    setSerials("");
    setName("");
    setNameTouched(false);
  };

  // ---- Après l'enregistrement
  if (saved) {
    const one = saved.length === 1 ? useStore.getState().db.entities[saved[0].id] || saved[0] : undefined;
    const assignable = one && one.type === "device" && qtyOf(one) === 1 && one.f.status !== "Attribué";
    return (
      <Modal title="Nouveau matériel" onClose={onClose} wide>
        <div className="stack">
          <div className="callout ok">
            <Icon name="CircleCheck" />
            <div>
              <b>{saved.length === 1 ? `« ${saved[0].name} » est enregistré.` : `${saved.length} fiches sont enregistrées.`}</b>
              {infra && <div className="small">Ce serveur est aussi dans « Capacité des serveurs » : rattachez-y ses machines virtuelles.</div>}
              {saved.some((e) => e.f.inventoryNumber) && (
                <div className="small">
                  N° d'inventaire : {saved.length === 1 ? saved[0].f.inventoryNumber : `${saved[0].f.inventoryNumber} à ${saved[saved.length - 1].f.inventoryNumber}`}
                </div>
              )}
            </div>
          </div>
          <div className="dv-after">
            <button onClick={again}>
              <Icon name="Copy" size={18} />
              <b>Ajouter le même</b>
              <span>Garde le type, le site, le modèle et l'état</span>
            </button>
            <button onClick={() => printLabels(saved.map((e) => useStore.getState().db.entities[e.id] || e), siteName)}>
              <Icon name="QrCode" size={18} />
              <b>Imprimer {saved.length > 1 ? `les ${saved.length} étiquettes` : "l'étiquette"}</b>
              <span>Le QR ouvre la fiche quand on le scanne</span>
            </button>
            {one && (
              <button onClick={() => onOpen(one.id)}>
                <Icon name="PanelRightOpen" size={18} />
                <b>Ouvrir la fiche</b>
                <span>Compléter ou relier</span>
              </button>
            )}
          </div>
          {assignable && (
            <div className="dv-assign">
              <Icon name="UserPlus" size={16} />
              <span>Attribuer à une personne</span>
              <input placeholder="Prénom et nom" value={assignee} onChange={(e) => setAssignee(e.target.value)} />
              <Btn
                small
                disabled={!assignee.trim()}
                onClick={() => {
                  upsert({ ...one!, f: { ...one!.f, status: "Attribué", assignedTo: assignee.trim() } });
                  notify(`Attribué à ${assignee.trim()}`);
                  setAssignee("");
                }}
              >
                Attribuer
              </Btn>
            </div>
          )}
          <div className="row end">
            <Btn kind="primary" onClick={onClose}>
              Terminer
            </Btn>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={
        <span className="row gap-s">
          Nouveau matériel
          {!infra && (
            <span className="seg small dv-mode">
              <button className={effMode === "one" ? "on" : ""} onClick={() => setMode("one")}>
                Un matériel
              </button>
              <button className={effMode === "lot" ? "on" : ""} onClick={() => setMode("lot")} title="Ex. 10 PC portables neufs en stock, sans numéro de série">
                Un lot
              </button>
              <button className={effMode === "serials" ? "on" : ""} onClick={() => setMode("serials")} title="Une fiche par numéro de série collé">
                Plusieurs n° de série
              </button>
            </span>
          )}
        </span>
      }
      onClose={onClose}
      wide
      footer={
        <>
          <span className="muted small grow">
            {type && effMode === "serials" ? `${serialList.length} fiche(s) seront créées` : type ? `Nom : ${shownName || "—"}` : "Commencez par le type"}
          </span>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn kind="primary" icon="Check" disabled={!type} onClick={save}>
            {effMode === "serials" && serialList.length > 1 ? `Créer ${serialList.length} fiches` : "Enregistrer"}
          </Btn>
        </>
      }
    >
      <div className="stack">
        {/* ---------- 1. Le type */}
        <div>
          <div className="lbl-t">Type · les plus courants</div>
          <div className="dv-tiles">
            {favorites.map((g) => {
              const on = g.members.some((m) => m.name === kind);
              return (
                <button key={g.label} className={`dv-tile ${on ? "on" : ""}`} onClick={() => pick(on ? kind : g.members[0].name)}>
                  <Icon name={g.icon} size={24} />
                  <span>{g.label}</span>
                </button>
              );
            })}
          </div>
          {tile && tile.members.length > 1 && (
            <div className="row gap-s mt-s">
              <span className="muted small">Préparé pour</span>
              <span className="seg small">
                {tile.members.map((m) => (
                  <button key={m.name} className={kind === m.name ? "on" : ""} onClick={() => pick(m.name)}>
                    {variant(m.name) || m.name}
                  </button>
                ))}
              </span>
              <Hint text="« Internet » : poste autonome relié à une box, pour travailler si le réseau Dyneff est coupé. « Réseau » : poste prêt à se brancher sur un réseau Dyneff reconstruit." />
            </div>
          )}
          <div className="dv-more">
            <button className="link-plain" onClick={() => setMore(!more)}>
              <Icon name={more ? "ChevronUp" : "ChevronDown"} size={15} /> Plus de types
              {type && !tile && !more && <b> · {type.name}</b>}
            </button>
            {more && (
              <div className="input-icon grow">
                <Icon name="Search" size={15} />
                <input placeholder="Chercher un type : imprimante, GPU, onduleur…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            )}
          </div>
          {more && (
            <div className="dv-fams">
              {families.map(({ fam, list }) => (
                <div key={fam} className="dv-fam">
                  <div className="dv-fam-t">{fam}</div>
                  <div className="row wrap gap-s">
                    {list.map((t) => (
                      <button key={t.name} className={`chip dv-chip ${kind === t.name ? "on" : ""}`} onClick={() => pick(t.name)} title={t.target === "infra" ? "Crée un composant d'infrastructure, visible dans « Capacité des serveurs »" : undefined}>
                        <Icon name={t.icon} size={13} />
                        {t.name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {!families.length && <p className="muted small">Aucun type ne correspond. Un administrateur peut en ajouter dans Paramètres → Types de matériel.</p>}
            </div>
          )}
        </div>

        {type && (
          <>
            {infra && (
              <div className="callout ok">
                <Icon name="Link" />
                <div className="small">Un seul objet : ce matériel (« {type.name} ») apparaît aussi dans « Capacité des serveurs »{type.questions === "serveur" ? ", et ses VM s'y rattachent" : ""}.</div>
              </div>
            )}

            {/* ---------- 2. L'essentiel */}
            <fieldset>
              <legend>L'essentiel</legend>
              <div className="form-grid">
                {!infra && (
                  <label>
                    <span className="lbl">État *</span>
                    <select value={f.status || ""} onChange={(e) => set("status", e.target.value)}>
                      {DEVICE_STATUS.filter((s) => s !== "Réformé").map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  <span className="lbl">Site</span>
                  <EntityPicker value={f.site} onChange={(v) => set("site", v)} types={["site"]} placeholder="Siège, agence, datacenter…" />
                </label>
                {effMode === "one" && (
                  <label>
                    <span className="lbl">Numéro de série</span>
                    <input value={f.serial || ""} onChange={(e) => set("serial", e.target.value || undefined)} placeholder="ex. 5CG3410142" />
                  </label>
                )}
                {effMode === "lot" && (
                  <label>
                    <span className="lbl">Combien ? *</span>
                    <input type="number" min={2} value={f.quantity ?? ""} onChange={(e) => set("quantity", e.target.value === "" ? undefined : Number(e.target.value))} placeholder="ex. 10" />
                  </label>
                )}
                {!infra && f.status === "Attribué" && effMode === "one" && (
                  <label>
                    <span className="lbl">Attribué à</span>
                    <input value={f.assignedTo || ""} onChange={(e) => set("assignedTo", e.target.value || undefined)} placeholder="Prénom et nom" />
                  </label>
                )}
                {effMode === "serials" && (
                  <label className="span3">
                    <span className="lbl">
                      Numéros de série, un par ligne <Hint text="Collez une colonne copiée depuis Excel ou depuis le bon de livraison. Une fiche est créée par numéro ; les doublons sont ignorés." />
                    </span>
                    <textarea rows={5} className="mono" value={serials} onChange={(e) => setSerials(e.target.value)} placeholder={"5CG3410142\n5CG3410143\n5CG3410144"} />
                    <span className="muted small">{serialList.length} numéro(s) reconnu(s)</span>
                  </label>
                )}
              </div>
              {dupSerials.length > 0 && (
                <div className="callout warn mt-s">
                  <Icon name="TriangleAlert" />
                  <div className="small">Déjà dans DynMapSI : {dupSerials.slice(0, 5).join(", ")}{dupSerials.length > 5 ? "…" : ""}. Vérifiez avant d'enregistrer.</div>
                </div>
              )}
            </fieldset>

            {/* ---------- Questions propres au type */}
            {questionGroups.map(([g, defs]) =>
              defs.length ? (
                <fieldset key={g}>
                  <legend>{g}</legend>
                  <div className="form-grid">
                    {defs.map((d) => (
                      <label key={d.key}>
                        <span className="lbl">
                          {d.label} <Hint text={d.help} />
                        </span>
                        <FieldInput def={d} value={f[d.key]} onChange={(v) => set(d.key, v)} />
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null
            )}
            {customDevice.length > 0 && (
              <fieldset>
                <legend>Autres informations</legend>
                <div className="form-grid">
                  {customDevice.map((d) => (
                    <label key={d.key}>
                      <span className="lbl">{d.label}</span>
                      <FieldInput def={d} value={f[d.key]} onChange={(v) => set(d.key, v)} />
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {/* ---------- 3. Détails repliés */}
            <div className="dv-details">
              <button className="link-plain" onClick={() => setDetails(!details)}>
                <Icon name={details ? "ChevronUp" : "ChevronDown"} size={15} /> Achat, garantie et nom de la fiche <span className="muted small">(facultatif)</span>
              </button>
              {details && (
                <div className="form-grid mt-s">
                  {effMode !== "serials" && (
                    <label className="span2">
                      <span className="lbl">Nom de la fiche</span>
                      <input
                        value={shownName}
                        onChange={(e) => {
                          setNameTouched(true);
                          setName(e.target.value);
                        }}
                      />
                    </label>
                  )}
                  {detailDefs.map((d) => (
                    <label key={d.key}>
                      <span className="lbl">
                        {d.label} <Hint text={d.help} />
                      </span>
                      {d.key === "inventoryNumber" && invProposal && effMode === "one" ? (
                        <input value={f.inventoryNumber || ""} placeholder={`${invProposal} (proposé)`} onChange={(e) => set("inventoryNumber", e.target.value || undefined)} />
                      ) : d.key === "inventoryNumber" && effMode === "serials" && cat.inventoryPrefix ? (
                        <input disabled value={`${invProposal} et suivants`} />
                      ) : (
                        <FieldInput def={d} value={f[d.key]} onChange={(v) => set(d.key, v)} />
                      )}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

const qtyOf = (d: Entity) => Math.max(1, Number(d.f.quantity) || 1);

