-- =====================================================================
-- DynMapSI : revue de la fiche Solution (2 décembre 2026), brouillons
-- personnels du Studio, parc matériel, arrivées et rôle « Équipe infra ».
-- =====================================================================

-- Rôle « Équipe infrastructure » (Lionel et son équipe)
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('superadmin','admin','editor','infra','business','declarant','reader'));

-- Nouveaux objets : matériel du parc, profils de poste, arrivées
ALTER TABLE entity DROP CONSTRAINT IF EXISTS entity_type_check;
ALTER TABLE entity ADD CONSTRAINT entity_type_check CHECK (type IN ('application','process','infra','data','flow','actor','site','vendor','risk','device','profile','arrival'));

-- Studio : un schéma non publié est un brouillon, visible de son seul propriétaire.
-- Les schémas existants restent visibles de tous (publiés).
ALTER TABLE diagram ADD COLUMN IF NOT EXISTS owner TEXT;
ALTER TABLE diagram ADD COLUMN IF NOT EXISTS published BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE diagram ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------
-- Fiches Solution : même règle que frontend/src/model/migrate.ts
-- ---------------------------------------------------------------------
CREATE FUNCTION pg_temp.solution_type(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE t
    WHEN 'Logiciel / progiciel' THEN 'Logiciel installé sur le poste'
    WHEN 'SaaS' THEN 'Application en ligne d''un fournisseur'
    WHEN 'Développement interne' THEN 'Application développée par Dyneff'
    WHEN 'Fichier Excel / Access critique' THEN 'Fichier Excel ou Access'
    WHEN 'IA' THEN 'Assistant IA'
    WHEN 'Matériel métier' THEN 'Équipement avec son logiciel'
    WHEN 'Service managé' THEN 'Service géré par un prestataire'
    WHEN 'Plateforme / middleware' THEN 'Brique technique (DSI)'
    WHEN 'Autre' THEN 'Je ne sais pas'
    WHEN 'No-code' THEN 'Application en ligne d''un fournisseur'
    ELSE t END
$$;

-- 1. Types de solution
UPDATE entity SET fields = jsonb_set(fields, '{solutionType}', to_jsonb(pg_temp.solution_type(fields->>'solutionType')))
 WHERE type = 'application' AND fields ? 'solutionType' AND pg_temp.solution_type(fields->>'solutionType') <> fields->>'solutionType';

-- 1 bis. Une solution peut avoir plusieurs types : le type devient une liste
UPDATE entity SET fields = jsonb_set(fields, '{solutionType}', jsonb_build_array(fields->>'solutionType'))
 WHERE type = 'application' AND jsonb_typeof(fields->'solutionType') = 'string' AND fields->>'solutionType' <> '';

-- 2. Criticité déduite de l'ancien niveau de dépendance quand elle est vide
UPDATE entity SET fields = fields || jsonb_build_object('criticality', CASE fields->>'dependency' WHEN 'Forte' THEN 'Élevée' WHEN 'Moyenne' THEN 'Moyenne' ELSE 'Faible' END)
 WHERE type = 'application' AND coalesce(fields->>'criticality', '') = '' AND fields->>'dependency' IN ('Forte', 'Moyenne', 'Faible');

-- 3. Solutions de rechange : nouveaux statuts, les « Écartées » disparaissent
UPDATE entity e SET fields = jsonb_set(e.fields, '{alternatives}', coalesce((
    SELECT jsonb_agg(CASE a->>'status'
                       WHEN 'À étudier' THEN jsonb_set(a, '{status}', '"Analysée"')
                       WHEN 'Retenue' THEN jsonb_set(a, '{status}', '"À prioriser"')
                       ELSE a END)
      FROM jsonb_array_elements(e.fields->'alternatives') a
     WHERE coalesce(a->>'status', '') <> 'Écartée'), '[]'::jsonb))
 WHERE type = 'application' AND jsonb_typeof(fields->'alternatives') = 'array';

-- 4. « Alternatives connues » (texte) → une solution de rechange « Analysée »
UPDATE entity SET fields = (fields - 'knownAlternatives') || jsonb_build_object('alternatives',
         coalesce(CASE WHEN jsonb_typeof(fields->'alternatives') = 'array' THEN fields->'alternatives' END, '[]'::jsonb)
         || jsonb_build_array(jsonb_build_object('name', left(btrim(fields->>'knownAlternatives'), 200), 'status', 'Analysée')))
 WHERE type = 'application' AND btrim(coalesce(fields->>'knownAlternatives', '')) <> '';

-- 5. Reprise possible : « À trancher » tant que rien n'est décidé
UPDATE entity SET fields = fields || '{"takeover":"À trancher"}'::jsonb
 WHERE type = 'application' AND coalesce(fields->>'takeover', '') = '';

-- Fiches modifiées par un déclarant, à revoir par la DSI
CREATE INDEX IF NOT EXISTS entity_review_idx ON entity ((fields->>'review')) WHERE type = 'application';
