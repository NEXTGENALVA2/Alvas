#!/usr/bin/env bash
# Brings a backup from backup.sh onto this server (a new one, after install.sh).
#   sudo bash restore.sh /path/to/dakghor-2027-01-05-0300.tar.gz
# Keeps the old server's keys, so saved logins to Facebook and couriers keep working.
set -euo pipefail
[ -f "${1:-}" ] || { echo "Usage: sudo bash restore.sh backup.tar.gz"; exit 1; }
cd "$(dirname "$0")"
TMP=$(mktemp -d); tar -xzf "$1" -C "$TMP"
NEWDOMAIN=$(grep ^DOMAIN= .env 2>/dev/null | cut -d= -f2 || true)
cp "$TMP/env" .env
# The new server may have a new address: keep its domain unless told otherwise.
[ -n "$NEWDOMAIN" ] && [ -z "${KEEP_DOMAIN:-}" ] && sed -i "s|^DOMAIN=.*|DOMAIN=$NEWDOMAIN|" .env
docker compose down
docker volume rm "$(basename "$(pwd)")_pgdata" >/dev/null 2>&1 || true
docker compose up -d postgres
until docker compose exec -T postgres pg_isready -U dakghor >/dev/null 2>&1; do sleep 2; done
docker compose exec -T postgres pg_restore -U dakghor -d dakghor --clean --if-exists --no-owner < "$TMP/db.dump" || true
docker compose up -d --build
docker compose cp "$TMP/uploads/." api:/data/uploads
rm -rf "$TMP"
echo "Restored. Open https://$(grep ^DOMAIN= .env | cut -d= -f2)"
