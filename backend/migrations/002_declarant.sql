-- Rôle « Déclarant » (repris de DynMap) : les référents métier déclarent
-- leurs solutions, la DSI les valide.
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('admin','editor','business','declarant','reader'));

-- File des déclarations à valider
CREATE INDEX IF NOT EXISTS entity_pending_idx ON entity ((fields->>'validation')) WHERE type = 'application';
