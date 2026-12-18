-- =====================================================================
-- 011 : schémas privés et partage (lot 3, décisions du 14 décembre 2026)
-- - deux types de schéma : applicatif ou d'infrastructure (logique, physique)
-- - partage par le propriétaire : personne, direction ou département, équipe,
--   ou tout le monde ; en lecture ou en modification
-- - les schémas déjà publiés redeviennent privés (point 64)
-- - la colonne generation sert à refuser l'écrasement entre deux personnes (point 69)
-- =====================================================================
ALTER TABLE diagram ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'applicatif';
ALTER TABLE diagram ADD COLUMN IF NOT EXISTS infra_view TEXT;
DO $$ BEGIN
  ALTER TABLE diagram ADD CONSTRAINT diagram_kind_ck CHECK (kind IN ('applicatif', 'infrastructure'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE diagram ADD CONSTRAINT diagram_infra_view_ck CHECK (infra_view IS NULL OR infra_view IN ('logique', 'physique'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS diagram_share (
  diagram_id  TEXT NOT NULL REFERENCES diagram(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('user', 'unit', 'everyone')),
  principal   TEXT NOT NULL DEFAULT '',
  level       TEXT NOT NULL CHECK (level IN ('read', 'write')),
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (diagram_id, kind, principal)
);
CREATE INDEX IF NOT EXISTS diagram_share_principal ON diagram_share (kind, principal);

-- Propriétaire manquant (schémas antérieurs aux brouillons) : son auteur, s'il est reconnu sans ambiguïté
UPDATE diagram d
   SET owner = (SELECT u.username FROM app_user u WHERE u.username = d.created_by OR u.display_name = d.created_by LIMIT 1)
 WHERE d.owner IS NULL
   AND (SELECT count(*) FROM app_user u WHERE u.username = d.created_by OR u.display_name = d.created_by) = 1;

-- Point 64 : plus de schéma « publié pour tous » ; chaque auteur repartage ce qu'il veut
UPDATE diagram SET published = false WHERE published;
ALTER TABLE diagram ALTER COLUMN published SET DEFAULT false;
