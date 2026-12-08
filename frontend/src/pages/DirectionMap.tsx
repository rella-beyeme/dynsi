import React, { useMemo, useState } from "react";
import { byType, useStore } from "../model/store";
import type { Entity } from "../model/types";
import { CRIT_COLOR, VALUE_LAYERS } from "../model/schema";
import { computeImpact, needsEdges } from "../model/graph";
import { directionOf, solutionInUnit } from "../model/solution";
import { orgUnits } from "../model/usage";
import { Badge, Btn, Icon } from "../ui/kit";
import { go } from "../ui/nav";

// =====================================================================
// Carte d'une direction (points 36 et 37) : ses outils rangés par couche
// de la chaîne de valeur, sur le modèle présenté par Gaz-Élec. La carte se
// dessine toute seule à partir des fiches. Choisir un outil montre ce qui
// tombe ensuite dans la direction s'il s'arrête, et l'activité touchée.
// =====================================================================

const NONE = "Place à préciser";

export default function DirectionMap({ params, onOpen }: { params: Record<string, string>; onOpen: (id: string) => void }) {
  const db = useStore((s) => s.db);
  const me = useStore((s) => s.me);
  const units = useMemo(() => orgUnits(db), [db]);
  const mine = me?.org_unit ? directionOf(db, me.org_unit)?.id : undefined;
  const unit = params.dir && db.entities[params.dir] ? params.dir : mine || units[0]?.id || "";
  const [focus, setFocus] = useState<string>();
  const apps = useMemo(() => byType(db, "application").filter((a) => a.f.status !== "Décommissionnée" && !a.f.allCompany && solutionInUnit(db, a, unit)), [db, unit]);
  const ids = new Set(apps.map((a) => a.id));
  // Tant qu'aucune place n'est renseignée, les outils sans place passent en tête et les couches vides sont repliées
  const anyPlaced = apps.some((a) => VALUE_LAYERS.includes(a.f.layer));
  const layers = anyPlaced ? [...VALUE_LAYERS, NONE] : [NONE];
  const byLayer = (l: string) => apps.filter((a) => (l === NONE ? !VALUE_LAYERS.includes(a.f.layer) : a.f.layer === l)).sort((x, y) => x.name.localeCompare(y.name, "fr"));
  // Dépendances entre les outils de la direction (« ne marche pas sans »)
  const needs = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const [a, b] of needsEdges(db)) if (ids.has(a) && ids.has(b) && a !== b) m.set(a, [...new Set([...(m.get(a) || []), b])]);
    return m;
  }, [db, unit, apps.length]);
  // Impact (point 37) : ce qui tombe dans la direction si l'outil choisi s'arrête
  const impact = useMemo(() => {
    if (!focus) return null;
    const r = computeImpact(db, focus, 8);
    const hit = [...r.impacted.entries()].filter(([id, v]) => v.level > 0 && db.entities[id]?.type === "application");
    const inDir = hit.filter(([id]) => ids.has(id)).map(([id, v]) => ({ e: db.entities[id], level: v.level }));
    const outside = hit.filter(([id]) => !ids.has(id)).length;
    return { inDir, outside, levels: new Map(hit.map(([id, v]) => [id, v.level])) };
  }, [db, focus, unit]);
  const f = focus ? db.entities[focus] : undefined;
  const revenue = (e: Entity) => (e.f.revenueImpact && e.f.revenueImpact !== "Je ne sais pas" ? e.f.revenueImpact : undefined);

  return (
    <div className="page dirmap">
      <div className="page-h no-print">
        <div>
          <h1>Carte d'une direction</h1>
          <p className="muted">Les outils de la direction, rangés selon leur place dans l'activité. Cliquez sur un outil pour voir ce qui tombe ensuite s'il s'arrête.</p>
        </div>
        <div className="row gap-s">
          <select value={unit} onChange={(e) => (setFocus(undefined), go("direction", { dir: e.target.value }))}>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.depth ? "    " : ""}
                {u.name}
              </option>
            ))}
          </select>
          <Btn icon="Printer" onClick={() => window.print()} title="Imprimer ou enregistrer en PDF">
            Imprimer
          </Btn>
        </div>
      </div>
      <h2 className="print-only">Carte des outils : {db.entities[unit]?.name}</h2>
      {!apps.length ? (
        <div className="card muted">Aucun outil n'est encore rattaché à {db.entities[unit]?.name || "cette direction"}. Les fiches où elle est propriétaire ou utilisatrice apparaîtront ici.</div>
      ) : (
        <>
          {f && impact && (
            <div className="callout warn mb no-print">
              <Icon name="Zap" />
              <div className="grow">
                <b>Si {f.name} s'arrête</b> :{" "}
                {impact.inDir.length ? (
                  <>
                    {impact.inDir.length} autre{impact.inDir.length > 1 ? "s" : ""} outil{impact.inDir.length > 1 ? "s" : ""} de la direction tombe{impact.inDir.length > 1 ? "nt" : ""} ensuite (
                    {impact.inDir.map((x) => x.e.name).join(", ")})
                  </>
                ) : (
                  "aucun autre outil de la direction ne dépend de lui d'après les fiches"
                )}
                {impact.outside ? `, et ${impact.outside} outil(s) d'autres directions` : ""}.
                {[f, ...impact.inDir.map((x) => x.e)].some(revenue) && (
                  <div className="small mt-xs">
                    Activité touchée :{" "}
                    {[f, ...impact.inDir.map((x) => x.e)]
                      .filter((e) => revenue(e) || e.f.revenueNote)
                      .map((e) => `${e.name} (${[revenue(e), e.f.revenueNote].filter(Boolean).join(", ")})`)
                      .join(" · ")}
                  </div>
                )}
              </div>
              <Btn small kind="ghost" onClick={() => setFocus(undefined)}>
                Effacer
              </Btn>
            </div>
          )}
          <div className="layers">
            {layers.map((l) => {
              const list = byLayer(l);
              if (!list.length && (l === NONE || !anyPlaced)) return null;
              return (
                <section key={l} className={`layer ${list.length ? "" : "empty"}`}>
                  <div className="layer-h">
                    {l} <span className="muted small">{list.length || ""}</span>
                  </div>
                  <div className="layer-b">
                    {list.map((a) => {
                      const lvl = impact?.levels.get(a.id);
                      return (
                        <button
                          key={a.id}
                          type="button"
                          className={`tool ${focus === a.id ? "focus" : ""} ${lvl ? "hit" : ""}`}
                          style={{ borderLeftColor: CRIT_COLOR[a.f.criticality] || "#cbd5e1" }}
                          onClick={() => setFocus(focus === a.id ? undefined : a.id)}
                          onDoubleClick={() => onOpen(a.id)}
                          title="Clic : ce qui tombe s'il s'arrête · double-clic : la fiche"
                        >
                          <b>{a.name}</b>
                          <span className="muted small">{[a.f.editor, a.f.criticality].filter(Boolean).join(" · ")}</span>
                          {needs.get(a.id) && <span className="small">ne marche pas sans : {needs.get(a.id)!.map((b) => db.entities[b]?.name).join(", ")}</span>}
                          {revenue(a) && <Badge color="#b45309">{revenue(a)}</Badge>}
                          {lvl && <Badge color="#EF3125">tombe ({lvl === 1 ? "directement" : `${lvl} étapes`})</Badge>}
                        </button>
                      );
                    })}
                    {!list.length && <span className="muted small">—</span>}
                  </div>
                </section>
              );
            })}
          </div>
          <p className="muted small no-print">
            {byLayer(NONE).length ? `${byLayer(NONE).length} outil(s) sans place renseignée : complétez « Place dans l'activité » (étape « Rechange, dépendance ») pour les ranger par couche. ` : ""}La couleur de la bordure suit la criticité.
          </p>
        </>
      )}
    </div>
  );
}
