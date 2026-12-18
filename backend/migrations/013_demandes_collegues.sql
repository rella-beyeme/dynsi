-- =====================================================================
-- 013 : un référent demande l'accès pour ses collègues (point 110)
-- La demande devient un accès préparé « à valider » : il ne sert à la
-- connexion qu'une fois validé par un administrateur.
-- =====================================================================
ALTER TABLE user_invite ADD COLUMN IF NOT EXISTS pending BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE user_invite ADD COLUMN IF NOT EXISTS requested_by TEXT;
