// =====================================================================
// Ce qu'on attend des référents, et pourquoi (points 115 et 122, 16 décembre).
// Les mêmes mots partout : accueil du référent, formulaire, message d'invitation.
// Retours de Karine Grèze et de Stéphane Bernardot, avis de François.
// =====================================================================

/** Point 115 : trois consignes, sans le mot « propriétaire » */
export const EXPECT: string[] = [
  "Déclarez tous les outils que vous utilisez, ceux de la DSI comme ceux que vous avez mis en place (Excel, abonnement, site web). Dans le doute, déclarez-le.",
  "L'outil est déjà dans le référentiel ? Ajoutez simplement votre direction dans « Qui l'utilise ». S'il est marqué « Toute l'entreprise », vous n'avez rien à faire.",
  "Remplissez ce que vous savez : « Je ne sais pas » est une bonne réponse. Si la DSI a acheté l'outil, c'est elle qui complète le contrat, le coût et l'hébergement.",
];

/** Point 122 : le pourquoi, avec l'exemple qui convainc */
export const WHY =
  "Pourquoi ? Récemment, le prix de la licence PC Soft (WinDev), sur laquelle tournent une centaine d'applications Dyneff, a été multiplié par plus de sept, sans solution de repli prête. Recenser nos outils permet de repérer à temps les éditeurs dont nous dépendons trop, de préparer une solution de repli et de répondre à la directive NIS 2. En retour, votre direction voit ses outils, leur coût et leur criticité dans son tableau de bord.";

/** Le même texte, pour un message (invitation, mail) */
export const EXPECT_TEXT = `Ce que nous attendons de vous :\n${EXPECT.map((l, i) => `${i + 1}. ${l}`).join("\n")}\n\n${WHY}`;
