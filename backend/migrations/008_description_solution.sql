-- =====================================================================
-- Fiche Solution : « Description » et « À quoi elle sert » font doublon.
-- On garde « À quoi elle sert » (fields.businessPurpose) : une description
-- déjà saisie y est reprise, puis effacée de la colonne description.
-- =====================================================================
UPDATE entity
   SET fields = jsonb_set(fields, '{businessPurpose}', to_jsonb(description)), description = NULL
 WHERE type = 'application' AND coalesce(btrim(description), '') <> '' AND coalesce(btrim(fields->>'businessPurpose'), '') = '';

UPDATE entity
   SET fields = jsonb_set(fields, '{businessPurpose}', to_jsonb((fields->>'businessPurpose') || E'\n\n' || description)), description = NULL
 WHERE type = 'application' AND coalesce(btrim(description), '') <> ''
   AND position(btrim(description) IN (fields->>'businessPurpose')) = 0;

UPDATE entity SET description = NULL WHERE type = 'application' AND description IS NOT NULL;
