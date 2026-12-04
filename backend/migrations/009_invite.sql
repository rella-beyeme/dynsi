-- =====================================================================
-- Rôle « Invité » (guest) : connecté, sans aucun accès, en attente qu'un
-- administrateur lui donne un rôle. Il remplace « Lecteur », qui voyait
-- tout en lecture.
-- - Les lecteurs existants deviennent invités.
-- - access_request : la demande que l'invité laisse à l'administrateur.
-- =====================================================================
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
UPDATE app_user SET role = 'guest' WHERE role = 'reader';
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('superadmin','admin','editor','business','declarant','guest'));
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS access_request JSONB;

ALTER TABLE user_invite DROP CONSTRAINT IF EXISTS user_invite_role_check;
UPDATE user_invite SET role = 'guest' WHERE role = 'reader';
ALTER TABLE user_invite ADD CONSTRAINT user_invite_role_check CHECK (role IN ('superadmin','admin','editor','business','declarant','guest'));
