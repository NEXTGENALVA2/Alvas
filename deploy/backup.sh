#!/usr/bin/env bash
# One file with the database, the uploaded pictures and the settings. Moving server = copy this file + restore.sh.
set -euo pipefail
cd "$(dirname "$0")"
OUT=../backups; mkdir -p "$OUT"
NAME="$OUT/dakghor-$(date +%F-%H%M).tar.gz"
TMP=$(mktemp -d)
docker compose exec -T postgres pg_dump -U dakghor -Fc dakghor > "$TMP/db.dump"
docker compose cp api:/data/uploads "$TMP/uploads" >/dev/null 2>&1 || mkdir -p "$TMP/uploads"
cp .env "$TMP/env"
tar -czf "$NAME" -C "$TMP" .
rm -rf "$TMP"
find "$OUT" -name 'dakghor-*.tar.gz' -mtime +14 -delete
echo "Backup: $NAME ($(du -h "$NAME" | cut -f1))"
