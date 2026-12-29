#!/bin/sh
# Run inside the db container or an equally trusted maintenance container.
set -eu
: "${POSTGRES_DB:?required}"
: "${POSTGRES_USER:?required}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
mkdir -p "$BACKUP_DIR"
pg_dump --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --format=custom --file="$BACKUP_DIR/version-platform-$(date -u +%Y%m%dT%H%M%SZ).dump"
