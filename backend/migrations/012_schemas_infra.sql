-- =====================================================================
-- 012 : schémas d'infrastructure sur le modèle d'Atlas (lot 4, points 66 à 68)
-- - site : le site dont le schéma est le plan (fiche Site de DynMapSI)
-- - graph : équipements, liaisons (ports, IP, type, état, VLAN), réseaux,
--   blocs en sous-carte et liens vers un autre site, au format d'Atlas
-- =====================================================================
ALTER TABLE diagram ADD COLUMN IF NOT EXISTS site TEXT;
ALTER TABLE diagram ADD COLUMN IF NOT EXISTS graph JSONB;
