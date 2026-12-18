-- =====================================================================
-- 014 : reprise d'Atlas (point 70, maquette validée le 17 décembre)
-- Chaque reprise est gardée avec ce qu'elle a créé, pour la retirer en
-- bloc, et avec une copie des fiches, des liens et des schémas faite
-- juste avant (données réelles : la table reste sur le serveur).
-- =====================================================================
CREATE TABLE IF NOT EXISTS atlas_reprise (
  id               SERIAL PRIMARY KEY,
  at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  by               TEXT,
  source           TEXT,
  label            TEXT,
  summary          JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_entities TEXT[] NOT NULL DEFAULT '{}',
  created_diagrams TEXT[] NOT NULL DEFAULT '{}',
  snapshot         JSONB,
  removed_at       TIMESTAMPTZ,
  removed_by       TEXT,
  removed          JSONB
);
