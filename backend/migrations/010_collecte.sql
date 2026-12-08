-- =====================================================================
-- 010 : collecte (retours des cellules et de Gaz-Élec, 8 décembre 2026)
-- - rattachement des utilisateurs à une direction ou un département
-- - type « Brique technique » élargi aux traitements automatiques
-- - statuts de projet regroupés en « En projet » (réservé à la DSI)
-- - échéance de collecte réglable
-- =====================================================================
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS org_unit TEXT;
ALTER TABLE user_invite ADD COLUMN IF NOT EXISTS org_unit TEXT;

UPDATE entity
   SET fields = jsonb_set(fields, '{solutionType}',
         (SELECT jsonb_agg(CASE WHEN t = 'Brique technique (DSI)' THEN 'Brique technique ou traitement automatique' ELSE t END)
            FROM jsonb_array_elements_text(fields->'solutionType') AS t))
 WHERE type = 'application' AND jsonb_typeof(fields->'solutionType') = 'array'
   AND fields->'solutionType' ? 'Brique technique (DSI)';

UPDATE entity SET fields = jsonb_set(fields, '{solutionType}', '"Brique technique ou traitement automatique"')
 WHERE type = 'application' AND fields->>'solutionType' = 'Brique technique (DSI)';

UPDATE entity SET fields = jsonb_set(fields, '{status}', '"En projet"')
 WHERE type = 'application' AND fields->>'status' IN ('En étude', 'En développement');

INSERT INTO app_setting (key, value) VALUES ('collect', '{"deadline": "2026-12-24"}')
ON CONFLICT (key) DO NOTHING;
