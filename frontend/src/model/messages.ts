// =====================================================================
// Messages aux déclarants (maquette validée le 18 décembre) : les encadrés
// d'aide que l'administrateur peut masquer ou réécrire dans
// Paramètres › Messages aux déclarants. Réglage « messages » (app_setting).
// =====================================================================
import { useStore } from "./store";
import { EXPECT } from "./guidance";

export type MsgDef = {
  id: string;
  place: "accueil" | "formulaire" | "liste";
  title: string;
  /** Texte d'origine ; {mot} = partie calculée, remplacée à l'affichage */
  text: string;
  /** Explication des parties calculées, montrée sous le champ */
  vars?: string;
  /** Texte calculé (dates) : on l'affiche ou on le masque, sans le réécrire */
  auto?: boolean;
  /** Toujours affiché (évite les doublons) */
  locked?: boolean;
  /** Masqué tant qu'il n'a pas de texte */
  offByDefault?: boolean;
  /** Plusieurs lignes : une ligne = un point de la liste */
  lines?: boolean;
};

export const MSG_PLACES: Record<MsgDef["place"], [string, string]> = {
  accueil: ["Accueil du déclarant", "en haut de son tableau de bord"],
  formulaire: ["Formulaire « Déclarer un outil »", "dans les étapes"],
  liste: ["Déclarer en liste", "fenêtre « Déclarer en liste »"],
};

export const MESSAGES: MsgDef[] = [
  { id: "collectDate", place: "accueil", title: "Date de la collecte", text: "Collecte jusqu'au 9 janvier : encore 22 jours.", auto: true },
  { id: "adminNote", place: "accueil", title: "Message de l'administrateur", text: "", offByDefault: true },
  { id: "formIntro", place: "formulaire", title: "Présentation « Recensons ensemble nos outils »", text: EXPECT.join("\n"), lines: true, vars: "Une ligne = un point de la liste." },
  { id: "formOptional", place: "formulaire", title: "Étape facultative", text: "Étape facultative : remplissez ce que vous savez. Sinon, la DSI complétera. Vous pouvez terminer à tout moment." },
  {
    id: "formDsiBought",
    place: "formulaire",
    title: "Outil acheté par la DSI",
    text: "{qui} : le coût et le contrat, c'est la DSI qui les complète. Dites seulement à quel point vous en dépendez.",
    vars: "{qui} devient « La DSI a acheté l'outil » ou « Vous ne savez pas qui a acheté l'outil ».",
  },
  { id: "formEndOfMain", place: "formulaire", title: "L'essentiel est fait", text: "Avec cette étape, l'essentiel est fait : vous pouvez terminer. Les étapes suivantes sont facultatives, la DSI les complétera." },
  { id: "formSimilar", place: "formulaire", title: "Une fiche ressemble déjà", text: "Une fiche ressemble déjà à ce nom : … Vérifiez avant d'en créer une nouvelle.", locked: true },
  {
    id: "bulkRoundTable",
    place: "liste",
    title: "Tour de table",
    text: "Pour un tour de table : téléchargez la liste des outils déjà connus pour {structure}, faites-la compléter (une colonne « On l'utilise ? » et des lignes vides pour ceux qui manquent), puis collez-la ici.",
    vars: "{structure} devient le nom de la direction ou de la filiale choisie.",
  },
];
export const MSG_BY_ID = Object.fromEntries(MESSAGES.map((m) => [m.id, m])) as Record<string, MsgDef>;
export const MSG_MAX = 600;

export type MsgSetting = Record<string, { off?: boolean; text?: string }>;

/** État d'un message : affiché ? et son texte (réglé ou d'origine). */
export function msgState(settings: MsgSetting | undefined, id: string): { on: boolean; text: string; custom: boolean } {
  const def = MSG_BY_ID[id];
  const s = settings?.[id] || {};
  const custom = !def.auto && typeof s.text === "string" && s.text.trim() !== "" && s.text !== def.text;
  const text = custom ? s.text! : def.text;
  if (def.locked) return { on: true, text: def.text, custom: false };
  if (def.offByDefault) return { on: s.off === false && text.trim() !== "", text, custom };
  return { on: s.off !== true, text, custom };
}

export function useMsg(id: string) {
  const settings = useStore((s) => s.db.settings?.messages);
  return msgState(settings, id);
}
