#!/bin/sh
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_password="$VERSION_APP_PASSWORD" \
  -v migrator_password="$VERSION_MIGRATOR_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE version_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='version_app') \gexec
SELECT format('ALTER ROLE version_app LOGIN PASSWORD %L', :'app_password') \gexec
SELECT format('CREATE ROLE version_migrator LOGIN PASSWORD %L', :'migrator_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='version_migrator') \gexec
SELECT format('ALTER ROLE version_migrator LOGIN PASSWORD %L', :'migrator_password') \gexec
GRANT CREATE ON DATABASE :"DBNAME" TO version_migrator;
GRANT USAGE ON SCHEMA public TO version_app, version_migrator;
GRANT CREATE ON SCHEMA public TO version_migrator;
ALTER ROLE version_app SET statement_timeout = '15s';
ALTER ROLE version_app SET lock_timeout = '5s';
SQL
