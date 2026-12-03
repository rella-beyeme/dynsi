-- =====================================================================
-- Réglages de l'application modifiables par les administrateurs.
-- Premier réglage : le catalogue des types de matériel (familles, types,
-- questions propres à chaque type, préfixe des numéros d'inventaire).
-- =====================================================================
CREATE TABLE IF NOT EXISTS app_setting (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);
