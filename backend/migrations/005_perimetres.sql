-- =====================================================================
-- Périmètres des déclarants : l'administrateur ouvre à un déclarant la
-- cartographie, les flux, l'infrastructure, le parc & PRA ou les arrivées,
-- en consultation ou en modification. Remplace le rôle « Équipe infra ».
-- =====================================================================

-- Périmètres cochés à la main (gardés d'une connexion à l'autre)
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS scopes JSONB NOT NULL DEFAULT '{}'::jsonb;
-- Périmètres donnés par les groupes AD / rôles Entra (recalculés à chaque connexion)
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS scopes_groups JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Les comptes « Équipe infrastructure » deviennent des déclarants avec le modèle « Équipe infra »
UPDATE app_user
   SET role = 'declarant',
       scopes = '{"solutions":"write","cartographie":"read","infra":"write","parc":"write"}'::jsonb
 WHERE role = 'infra';

ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('superadmin','admin','editor','business','declarant','reader'));
