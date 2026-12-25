#!/usr/bin/env bash
set -euo pipefail

# Brindhavan PostgreSQL Restore Script
# Usage: ./scripts/restore-postgres.sh ./backups/brindhavan_YYYYMMDDTHHMMSSZ.dump
DUMP_FILE="${1:?Usage: restore-postgres.sh <dump-file>}"

if [ ! -f "$DUMP_FILE" ]; then
  echo "ERROR: Dump file not found: $DUMP_FILE"
  exit 1
fi

if [ -n "${DATABASE_URL:-}" ]; then
  pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" "$DUMP_FILE"
else
  CONTAINER="${POSTGRES_CONTAINER:-brindhavan-postgres}"
  DB_USER="${POSTGRES_USER:-brindhavan}"
  DB_NAME="${POSTGRES_DB:-brindhavan}"
  docker exec -i "$CONTAINER" pg_restore --clean --if-exists --no-owner -U "$DB_USER" -d "$DB_NAME" < "$DUMP_FILE"
fi

echo "Restore complete from: $DUMP_FILE"
