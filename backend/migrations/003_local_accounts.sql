-- Comptes locaux (e-mail + mot de passe) et rôle « Super administrateur ».
-- Les mots de passe sont hachés (scrypt, sel aléatoire) : jamais stockés en clair.
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_auth_source_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_auth_source_check CHECK (auth_source IN ('entra','ad','dev','local'));
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('superadmin','admin','editor','business','declarant','reader'));

ALTER TABLE app_user ADD COLUMN IF NOT EXISTS password_hash        TEXT;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS password_changed_at  TIMESTAMPTZ;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS failed_logins        INT NOT NULL DEFAULT 0;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS locked_until         TIMESTAMPTZ;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS is_test              BOOLEAN NOT NULL DEFAULT false;

-- Un compte local = un e-mail unique (insensible à la casse)
CREATE UNIQUE INDEX IF NOT EXISTS app_user_local_email_idx ON app_user (lower(username)) WHERE auth_source = 'local';
