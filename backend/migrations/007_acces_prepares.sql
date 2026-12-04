-- =====================================================================
-- Accès préparés : l'administrateur fixe à l'avance, par adresse e-mail,
-- le rôle et les périmètres d'une personne qui ne s'est pas encore connectée.
-- À sa première connexion (Microsoft ou AD), son compte les reprend, figés.
-- =====================================================================
CREATE TABLE IF NOT EXISTS user_invite (
  id           SERIAL PRIMARY KEY,
  email        TEXT NOT NULL,                 -- en minuscules
  display_name TEXT,
  role         TEXT NOT NULL CHECK (role IN ('superadmin','admin','editor','business','declarant','reader')),
  scopes       JSONB NOT NULL DEFAULT '{}'::jsonb,
  note         TEXT,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at      TIMESTAMPTZ,
  used_by      INTEGER REFERENCES app_user(id) ON DELETE SET NULL
);
-- Une seule préparation en attente par adresse
CREATE UNIQUE INDEX IF NOT EXISTS user_invite_pending ON user_invite (email) WHERE used_at IS NULL;
