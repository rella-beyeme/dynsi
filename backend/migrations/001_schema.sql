-- =====================================================================
-- DynSI — schéma PostgreSQL 16
-- Principes ISO 27001 :
--   * journal d'audit en ajout seul (UPDATE/DELETE interdits par trigger) ;
--   * révisions de schémas immuables (seul le statut peut évoluer) ;
--   * aucun mot de passe stocké (authentification Entra ID ou AD).
-- =====================================================================

CREATE TABLE app_user (
  id             SERIAL PRIMARY KEY,
  username       TEXT NOT NULL,
  auth_source    TEXT NOT NULL CHECK (auth_source IN ('entra','ad','dev')),
  external_id    TEXT,                               -- oid Entra / objectGUID AD
  display_name   TEXT,
  email          TEXT,
  role           TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('admin','editor','business','reader')),
  role_locked    BOOLEAN NOT NULL DEFAULT false,     -- rôle figé à la main par un admin
  active         BOOLEAN NOT NULL DEFAULT true,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (auth_source, username)
);

-- Sessions côté serveur (connect-pg-simple)
CREATE TABLE "session" (
  sid    VARCHAR NOT NULL PRIMARY KEY,
  sess   JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);
CREATE INDEX session_expire_idx ON "session" (expire);

-- ---------------------------------------------------------------------
-- Journal d'audit (ajout seul)
-- ---------------------------------------------------------------------
CREATE TABLE audit_log (
  id           BIGSERIAL PRIMARY KEY,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id      INT REFERENCES app_user(id),
  username     TEXT,
  action       TEXT NOT NULL,
  target_type  TEXT,
  target_id    TEXT,
  target_label TEXT,
  detail       JSONB,
  ip           TEXT,
  user_agent   TEXT
);
CREATE INDEX audit_at_idx ON audit_log (at DESC);
CREATE INDEX audit_target_idx ON audit_log (target_id);

CREATE FUNCTION audit_log_readonly() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Le journal d''audit est en ajout seul (ISO 27001 A.8.15)';
END $$;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_readonly();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_readonly();

-- ---------------------------------------------------------------------
-- Référentiel
-- ---------------------------------------------------------------------
CREATE TABLE entity (
  id           TEXT PRIMARY KEY CHECK (id ~ '^[a-z]{2,6}-[A-Za-z0-9_-]{1,60}$'),
  type         TEXT NOT NULL CHECK (type IN ('application','process','infra','data','flow','actor','site','vendor','risk')),
  name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  code         TEXT CHECK (code IS NULL OR length(code) <= 50),
  description  TEXT CHECK (description IS NULL OR length(description) <= 4000),
  fields       JSONB NOT NULL DEFAULT '{}'::jsonb,
  source       TEXT NOT NULL DEFAULT 'manuel' CHECK (source IN ('manuel','import','découverte')),
  version      INT NOT NULL DEFAULT 1,
  created_by   TEXT,
  updated_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX entity_type_idx ON entity (type);
CREATE UNIQUE INDEX entity_code_uq ON entity (upper(code)) WHERE code IS NOT NULL;
CREATE INDEX entity_fields_gin ON entity USING gin (fields);

CREATE TABLE relation (
  id       TEXT PRIMARY KEY,
  kind     TEXT NOT NULL CHECK (kind IN ('supports','hosted_on','depends_on','uses_data','located_at','responsible','provided_by')),
  from_id  TEXT NOT NULL REFERENCES entity(id) ON DELETE CASCADE,
  to_id    TEXT NOT NULL REFERENCES entity(id) ON DELETE CASCADE,
  role     TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_id <> to_id)
);
CREATE UNIQUE INDEX relation_uq ON relation (kind, from_id, to_id, coalesce(role, ''));
CREATE INDEX relation_from_idx ON relation (from_id);
CREATE INDEX relation_to_idx ON relation (to_id);

CREATE TABLE custom_field (
  entity_type TEXT PRIMARY KEY,
  fields      JSONB NOT NULL DEFAULT '[]'::jsonb
);

-- ---------------------------------------------------------------------
-- Conformité
-- ---------------------------------------------------------------------
CREATE TABLE framework (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  version   TEXT,
  editable  BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE requirement (
  id            TEXT PRIMARY KEY,
  framework_id  TEXT NOT NULL REFERENCES framework(id) ON DELETE CASCADE,
  ref           TEXT NOT NULL,
  title         TEXT NOT NULL,
  description   TEXT,
  applies_to    TEXT[] NOT NULL DEFAULT '{}'
);
CREATE TABLE assessment (
  id              TEXT PRIMARY KEY,
  requirement_id  TEXT NOT NULL REFERENCES requirement(id) ON DELETE CASCADE,
  entity_id       TEXT NOT NULL REFERENCES entity(id) ON DELETE CASCADE,
  status          TEXT NOT NULL CHECK (status IN ('Non évalué','Non conforme','Partiel','Conforme','Non applicable')),
  evidence        TEXT,
  assessed_at     DATE,
  assessed_by     TEXT,
  UNIQUE (requirement_id, entity_id)
);

CREATE TABLE vendor_answer (
  vendor_id    TEXT NOT NULL REFERENCES entity(id) ON DELETE CASCADE,
  question_id  TEXT NOT NULL,
  answer       TEXT NOT NULL CHECK (answer IN ('Oui','Partiel','Non','—')),
  evidence     TEXT,
  updated_by   TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (vendor_id, question_id)
);

-- ---------------------------------------------------------------------
-- Découverte
-- ---------------------------------------------------------------------
CREATE TABLE discovery_source (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  kind      TEXT,
  feeds     TEXT,
  mode      TEXT,
  enabled   BOOLEAN NOT NULL DEFAULT false,
  last_run  TIMESTAMPTZ,
  last_error TEXT,
  note      TEXT
);
CREATE TABLE discovery_item (
  id                 TEXT PRIMARY KEY,
  source_id          TEXT NOT NULL REFERENCES discovery_source(id),
  kind               TEXT NOT NULL,
  label              TEXT NOT NULL,
  data               JSONB NOT NULL DEFAULT '{}'::jsonb,
  status             TEXT NOT NULL DEFAULT 'À qualifier' CHECK (status IN ('À qualifier','Rapproché','Créé','Ignoré')),
  matched_entity_id  TEXT REFERENCES entity(id) ON DELETE SET NULL,
  first_seen         TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_id, label)
);

-- ---------------------------------------------------------------------
-- Studio : schémas et révisions immuables
-- ---------------------------------------------------------------------
CREATE TABLE diagram (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  description  TEXT,
  elements     JSONB NOT NULL DEFAULT '[]'::jsonb,
  files        JSONB NOT NULL DEFAULT '{}'::jsonb,
  generation   INT NOT NULL DEFAULT 0,
  deleted_at   TIMESTAMPTZ,                     -- suppression logique : les versions restent consultables
  created_by   TEXT,
  updated_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE diagram_revision (
  diagram_id       TEXT NOT NULL REFERENCES diagram(id) ON DELETE RESTRICT,
  n                INT NOT NULL,
  at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  author           TEXT NOT NULL,
  comment          TEXT,
  status           TEXT NOT NULL CHECK (status IN ('Brouillon','Validée','Archivée','Obsolète')),
  elements         JSONB NOT NULL,
  linked_ids       TEXT[] NOT NULL DEFAULT '{}',
  source_revision  INT,
  sha256           TEXT NOT NULL,
  PRIMARY KEY (diagram_id, n)
);

CREATE FUNCTION diagram_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une révision de schéma ne peut pas être supprimée';
  END IF;
  IF NEW.elements IS DISTINCT FROM OLD.elements OR NEW.sha256 <> OLD.sha256 OR NEW.n <> OLD.n
     OR NEW.at <> OLD.at OR NEW.author <> OLD.author OR NEW.comment IS DISTINCT FROM OLD.comment THEN
    RAISE EXCEPTION 'Une révision est immuable : seul son statut peut évoluer';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER diagram_revision_immutable BEFORE UPDATE OR DELETE ON diagram_revision
  FOR EACH ROW EXECUTE FUNCTION diagram_revision_guard();

CREATE TABLE saved_view (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  params      JSONB NOT NULL,
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
