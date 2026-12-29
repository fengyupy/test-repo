BEGIN;

CREATE TYPE user_status AS ENUM ('active', 'disabled');
CREATE TYPE platform_role AS ENUM ('member', 'admin');
CREATE TYPE application_role AS ENUM ('owner', 'maintainer', 'viewer');
CREATE TYPE version_status AS ENUM ('unpublished', 'published', 'deprecated');
CREATE TYPE external_link_type AS ENUM ('code', 'build', 'deployment', 'document', 'other');
CREATE TYPE audit_scope AS ENUM ('business', 'security');
CREATE TYPE audit_result AS ENUM ('success', 'denied');

CREATE TABLE schema_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  status user_status NOT NULL DEFAULT 'active',
  platform_role platform_role NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  CONSTRAINT users_username_trimmed_ck CHECK (username = btrim(username) AND username <> ''),
  CONSTRAINT users_username_length_ck CHECK (char_length(username) BETWEEN 1 AND 64),
  CONSTRAINT users_display_name_ck CHECK (display_name = btrim(display_name) AND char_length(display_name) BETWEEN 1 AND 120),
  CONSTRAINT users_lock_version_ck CHECK (lock_version > 0)
);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT auth_sessions_expiry_ck CHECK (expires_at > created_at),
  CONSTRAINT auth_sessions_token_hash_ck CHECK (octet_length(token_hash) = 32)
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
CREATE INDEX auth_sessions_expiry_idx ON auth_sessions(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_key text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  archived_at timestamptz,
  archived_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  CONSTRAINT applications_key_ck CHECK (app_key = btrim(app_key) AND char_length(app_key) BETWEEN 1 AND 64),
  CONSTRAINT applications_name_ck CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT applications_archive_ck CHECK ((archived_at IS NULL AND archived_by IS NULL) OR (archived_at IS NOT NULL AND archived_by IS NOT NULL)),
  CONSTRAINT applications_lock_version_ck CHECK (lock_version > 0)
);
CREATE INDEX applications_archived_idx ON applications(archived_at) WHERE archived_at IS NOT NULL;

CREATE TABLE application_members (
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role application_role NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (application_id, user_id),
  CONSTRAINT application_members_lock_version_ck CHECK (lock_version > 0)
);
CREATE INDEX application_members_user_idx ON application_members(user_id, application_id);
CREATE INDEX application_members_owner_idx ON application_members(application_id) WHERE role = 'owner';

CREATE TABLE versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE RESTRICT,
  version_number text NOT NULL,
  status version_status NOT NULL DEFAULT 'unpublished',
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  change_summary text NOT NULL,
  planned_release_date date,
  actual_release_date date,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  CONSTRAINT versions_number_ck CHECK (version_number = btrim(version_number) AND char_length(version_number) BETWEEN 1 AND 128),
  CONSTRAINT versions_summary_ck CHECK (btrim(change_summary) <> '' AND char_length(change_summary) <= 10000),
  CONSTRAINT versions_status_date_ck CHECK ((status = 'published' AND actual_release_date IS NOT NULL) OR (status = 'unpublished' AND actual_release_date IS NULL) OR status = 'deprecated'),
  CONSTRAINT versions_lock_version_ck CHECK (lock_version > 0),
  CONSTRAINT versions_app_number_uq UNIQUE (application_id, version_number)
);
CREATE INDEX versions_updated_id_idx ON versions(updated_at DESC, id DESC);
CREATE INDEX versions_app_updated_id_idx ON versions(application_id, updated_at DESC, id DESC);
CREATE INDEX versions_owner_idx ON versions(owner_id);
CREATE INDEX versions_actual_release_idx ON versions(actual_release_date);
CREATE INDEX versions_status_idx ON versions(status);

CREATE TABLE external_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES versions(id) ON DELETE RESTRICT,
  name text NOT NULL,
  type external_link_type NOT NULL,
  url text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_version integer NOT NULL DEFAULT 1,
  CONSTRAINT external_links_name_ck CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT external_links_url_ck CHECK (char_length(url) BETWEEN 1 AND 2048 AND url ~* '^https?://'),
  CONSTRAINT external_links_lock_version_ck CHECK (lock_version > 0)
);
CREATE INDEX external_links_version_idx ON external_links(version_id, created_at, id);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope audit_scope NOT NULL,
  result audit_result NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  application_id uuid REFERENCES applications(id) ON DELETE RESTRICT,
  object_type text NOT NULL,
  object_id uuid,
  action text NOT NULL,
  changes jsonb,
  details jsonb,
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_events_scope_result_ck CHECK ((scope = 'business' AND result = 'success') OR scope = 'security'),
  CONSTRAINT audit_events_object_id_ck CHECK (scope = 'security' OR object_id IS NOT NULL),
  CONSTRAINT audit_events_object_type_ck CHECK (object_type IN ('user', 'application', 'application_member', 'version', 'external_link', 'auth_session')),
  CONSTRAINT audit_events_action_ck CHECK (action = btrim(action) AND char_length(action) BETWEEN 1 AND 64),
  CONSTRAINT audit_events_changes_object_ck CHECK (changes IS NULL OR jsonb_typeof(changes) = 'object'),
  CONSTRAINT audit_events_details_object_ck CHECK (details IS NULL OR jsonb_typeof(details) = 'object')
);
CREATE INDEX audit_events_business_object_idx ON audit_events(object_type, object_id, created_at DESC, id DESC) WHERE scope = 'business';
CREATE INDEX audit_events_application_idx ON audit_events(application_id, created_at DESC, id DESC);
CREATE INDEX audit_events_security_idx ON audit_events(created_at DESC, id DESC) WHERE scope = 'security';
CREATE INDEX audit_events_request_idx ON audit_events(request_id);

CREATE OR REPLACE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;
CREATE TRIGGER audit_events_append_only_trg BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'version_app') THEN
    GRANT SELECT, INSERT, UPDATE ON users, auth_sessions, applications, application_members, versions, external_links TO version_app;
    GRANT DELETE ON application_members, external_links TO version_app;
    GRANT SELECT, INSERT ON audit_events TO version_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM version_app;
    REVOKE DELETE ON users, applications, versions FROM version_app;
  END IF;
END;
$$;

INSERT INTO schema_migrations (name) VALUES ('001-initial-schema');
COMMIT;
