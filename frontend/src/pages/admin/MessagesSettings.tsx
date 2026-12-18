// =====================================================================
// Paramètres › Messages aux déclarants (maquette validée le 18 décembre).
// Chaque encadré d'aide : affiché ou masqué, texte d'origine ou réécrit,
// avec un aperçu. Tout passe au journal d'audit.
// =====================================================================
import React, { useState } from "react";
import { useStore } from "../../model/store";
import { MESSAGES, MSG_MAX, MSG_PLACES, msgState, type MsgDef } from "../../model/messages";
import { Btn, Icon } from "../../ui/kit";
import { MsgText } from "../../ui/MsgText";

const short = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n).trim()}…` : t);
const EXAMPLE: Record<string, Record<string, React.ReactNode>> = {
  formDsiBought: { qui: "La DSI a acheté l'outil" },
  bulkRoundTable: { structure: <b>Commerce produits pétroliers</b> },
};

export function MessagesSettings() {
  const settings = useStore((s) => s.db.settings?.messages);
  const setMessage = useStore((s) => s.setMessage);
  const notify = useStore((s) => s.notify);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const edit = (m: MsgDef) => {
    setOpen(m.id);
    setDraft(msgState(settings, m.id).text);
  };
  const toggle = (m: MsgDef) => {
    const st = msgState(settings, m.id);
    const cur = settings?.[m.id] || {};
    if (m.offByDefault && !st.on && !st.text.trim()) {
      notify("Écrivez d'abord le texte du message", "warn");
      return edit(m);
    }
    setMessage(m.id, { ...cur, off: st.on }, `« ${m.title} » ${st.on ? "masqué" : "affiché"}`);
    notify(st.on ? "Message masqué pour les déclarants" : "Message affiché pour les déclarants");
  };
  const save = (m: MsgDef) => {
    const text = draft.replace(/\r/g, "").trim().slice(0, MSG_MAX);
    const cur = settings?.[m.id] || {};
    const isOrigin = text === m.text.trim();
    if (m.offByDefault) {
      setMessage(m.id, text ? { off: false, text } : null, text ? `« ${m.title} » : nouveau texte, affiché` : `« ${m.title} » retiré`);
    } else {
      if (!text) return notify("Le texte ne peut pas être vide : masquez plutôt le message", "warn");
      setMessage(m.id, { ...(cur.off !== undefined ? { off: cur.off } : {}), ...(isOrigin ? {} : { text }) }, `« ${m.title} » : ${isOrigin ? "texte d'origine" : "texte modifié"}`);
    }
    setOpen(null);
    notify("Message enregistré");
  };
  const reset = (m: MsgDef) => {
    const cur = settings?.[m.id] || {};
    setMessage(m.id, cur.off !== undefined && !m.offByDefault ? { off: cur.off } : null, `« ${m.title} » : texte d'origine remis`);
    setOpen(null);
    notify("Texte d'origine remis");
  };

  return (
    <div className="stack">
      <div className="set-h">
        <div>
          <h2>Messages aux déclarants</h2>
          <p className="muted">Les encadrés d'aide que voient les déclarants. Masquez-les ou changez leur texte : le changement est immédiat pour tous.</p>
        </div>
      </div>
      {(Object.keys(MSG_PLACES) as MsgDef["place"][]).map((place) => (
        <section key={place} className="card pad-0 msg-group">
          <header>
            <b>{MSG_PLACES[place][0]}</b>
            <span className="muted small">{MSG_PLACES[place][1]}</span>
          </header>
          {MESSAGES.filter((m) => m.place === place).map((m) => {
            const st = msgState(settings, m.id);
            const isOpen = open === m.id;
            const dsi = !m.auto && /\bDSI\b/.test(st.text);
            return (
              <div key={m.id} className={`msg-row${isOpen ? " open" : ""}`}>
                <div className="msg-line">
                  {m.locked ? (
                    <span className="msg-lock" title="Toujours affiché : il évite les doublons">
                      <Icon name="Lock" size={14} />
                    </span>
                  ) : (
                    <button type="button" role="switch" aria-checked={st.on} aria-label={`${st.on ? "Masquer" : "Afficher"} « ${m.title} »`} className={`msg-switch${st.on ? " on" : ""}`} onClick={() => toggle(m)}>
                      <i />
                    </button>
                  )}
                  <div className={`msg-txt${st.on || m.locked ? "" : " off"}`}>
                    <div className="msg-title">
                      {m.title}
                      {m.auto && <span className="msg-tag">texte automatique</span>}
                      {m.locked && <span className="msg-tag">toujours affiché</span>}
                      {st.custom && !m.offByDefault && <span className="msg-tag blue">modifié</span>}
                      {dsi && <span className="msg-tag dsi">parle de la DSI</span>}
                    </div>
                    {!isOpen && <div className="msg-sub">{m.offByDefault && !st.text.trim() ? "Aucun texte pour l'instant : écrivez une annonce pour tous les déclarants." : short(st.text.replace(/\n/g, " · ").replace(/\{[a-z]+\}/g, "…"), 140)}</div>}
                  </div>
                  {!m.auto && !m.locked && !isOpen && (
                    <button type="button" className="link-plain msg-edit" onClick={() => edit(m)}>
                      Modifier
                    </button>
                  )}
                </div>
                {isOpen && (
                  <div className="msg-editor">
                    <label className="lbl" htmlFor={`msg-${m.id}`}>
                      Texte
                    </label>
                    <textarea id={`msg-${m.id}`} rows={m.lines ? 5 : 3} maxLength={MSG_MAX} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus placeholder={m.offByDefault ? "Ex. : la collecte se termine le 9 janvier, pensez à déclarer vos outils Excel." : undefined} />
                    <div className="msg-help">
                      <span>{m.vars ? m.vars : m.text ? `Texte d'origine : « ${short(m.text.replace(/\n/g, " · "), 90)} »` : "Laissez vide pour retirer le message."}</span>
                      <span>
                        {draft.length} / {MSG_MAX}
                      </span>
                    </div>
                    {draft.trim() && (
                      <>
                        <div className="lbl" style={{ marginTop: 12 }}>
                          Ce que verra le déclarant
                        </div>
                        <div className="callout small">
                          <Icon name={m.id === "adminNote" ? "Megaphone" : "Info"} size={15} />
                          <div>
                            {m.lines ? (
                              <ol className="expect">
                                {draft
                                  .split("\n")
                                  .filter((l) => l.trim())
                                  .map((l, i) => (
                                    <li key={i}>{l}</li>
                                  ))}
                              </ol>
                            ) : (
                              <MsgText text={draft} vars={EXAMPLE[m.id]} />
                            )}
                          </div>
                        </div>
                      </>
                    )}
                    <div className="row gap-s" style={{ marginTop: 14 }}>
                      <Btn kind="primary" onClick={() => save(m)}>
                        Enregistrer
                      </Btn>
                      <Btn onClick={() => setOpen(null)}>Annuler</Btn>
                      <span className="grow" />
                      {st.custom && !m.offByDefault && (
                        <button type="button" className="link-plain msg-edit" onClick={() => reset(m)}>
                          Remettre le texte d'origine
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
