import React from "react";

/** Texte d'un message aux déclarants : {mot} remplacé par sa valeur, retours à la ligne gardés. */
export function MsgText({ text, vars = {} }: { text: string; vars?: Record<string, React.ReactNode> }) {
  const parts = text.split(/(\{[a-z]+\})/g);
  return (
    <span style={{ whiteSpace: "pre-line" }}>
      {parts.map((p, i) => {
        const k = /^\{([a-z]+)\}$/.exec(p)?.[1];
        return <React.Fragment key={i}>{k && k in vars ? vars[k] : p}</React.Fragment>;
      })}
    </span>
  );
}
