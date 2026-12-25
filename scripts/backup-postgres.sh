#!/usr/bin/env bash
set -euo pipefail

# Brindhavan PostgreSQL Automated Backup Script
# Usage: DATABASE_URL=postgresql://... ./scripts/backup-postgres.sh [output_dir]
OUT_DIR="${1:-./backups}"
mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${OUT_DIR}/brindhavan_${STAMP}.dump"

if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump -Fc "$DATABASE_URL" > "$OUT_FILE"
else
  CONTAINER="${POSTGRES_CONTAINER:-brindhavan-postgres}"
  DB_USER="${POSTGRES_USER:-brindhavan}"
  DB_NAME="${POSTGRES_DB:-brindhavan}"
  docker exec "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$OUT_FILE"
fi

echo "Backup written: $OUT_FILE"
